import 'dart:async';
import 'dart:io';
import 'dart:math';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/providers.dart';
import '../data/prescription_outbox_store.dart';
import '../domain/prescription.dart';
import '../domain/scan_file.dart';
import 'clinical_providers.dart';
import 'prescriptions_providers.dart';

/// Prescriptions are sent in the background (owner decision, 2026-12-10).
///
/// Tapping Send copies the file into the app's private storage and queues it
/// here; the customer can leave the screen at once. The queue sends one file
/// at a time and keeps them across a closed or killed app: whatever is left is
/// sent at the next launch, when the app comes back to the foreground, and
/// when the connection returns. A network or server failure waits and tries
/// again (5 s, 20 s, 1 min, 3 min, then every 10 min); a refusal retrying
/// cannot fix (a 4xx) stays on the "My prescriptions" screen with Retry and
/// Remove.
///
/// It does not send while the app is suspended: iOS and Android stop a plain
/// Dart request soon after the app leaves the screen. The file waits on the
/// phone instead and goes as soon as the app is open again, so nothing has to
/// be photographed twice.
enum OutboxStatus { waiting, sending, retrying, failed }

class OutboxItem {
  const OutboxItem({
    required this.job,
    this.status = OutboxStatus.waiting,
    this.sent = 0,
    this.nextAttempt,
    this.message,
  });

  final OutboxJob job;
  final OutboxStatus status;

  /// Bytes on the wire while [OutboxStatus.sending].
  final int sent;

  final DateTime? nextAttempt;

  /// Why it is waiting or failed, in the customer's words.
  final String? message;

  /// 0..1 while sending, else null.
  double? get progress => status == OutboxStatus.sending && job.bytes > 0
      ? (sent / job.bytes).clamp(0.0, 1.0)
      : null;

  OutboxItem copyWith({
    OutboxJob? job,
    OutboxStatus? status,
    int? sent,
    DateTime? nextAttempt,
    String? message,
    bool clearNextAttempt = false,
    bool clearMessage = false,
  }) => OutboxItem(
    job: job ?? this.job,
    status: status ?? this.status,
    sent: sent ?? this.sent,
    nextAttempt: clearNextAttempt ? null : (nextAttempt ?? this.nextAttempt),
    message: clearMessage ? null : (message ?? this.message),
  );
}

class OutboxState {
  const OutboxState({
    this.items = const <OutboxItem>[],
    this.delivered = const <String>{},
    this.loaded = false,
  });

  final List<OutboxItem> items;

  /// Job ids sent since launch, so the upload screen can say "received".
  final Set<String> delivered;

  final bool loaded;

  OutboxItem? find(String? id) {
    for (final OutboxItem i in items) {
      if (i.job.id == id) return i;
    }
    return null;
  }

  /// The signed-in customer's jobs. Another account's never show.
  List<OutboxItem> forUser(String? userId) => <OutboxItem>[
    for (final OutboxItem i in items)
      if (i.job.userId == userId) i,
  ];
}

/// Retry delays after each failed attempt; the last repeats.
const List<Duration> kOutboxBackoff = <Duration>[
  Duration(seconds: 5),
  Duration(seconds: 20),
  Duration(minutes: 1),
  Duration(minutes: 3),
  Duration(minutes: 10),
];

/// The outbox folder in the app's private storage.
final Provider<Future<Directory> Function()> outboxDirectoryProvider =
    Provider<Future<Directory> Function()>(
      (Ref ref) => () async {
        final Directory base = await getApplicationSupportDirectory();
        final Directory dir = Directory('${base.path}/prescription-outbox');
        if (!dir.existsSync()) await dir.create(recursive: true);
        return dir;
      },
    );

final Provider<PrescriptionOutboxStore> prescriptionOutboxStoreProvider =
    Provider<PrescriptionOutboxStore>(
      (Ref ref) => PrescriptionOutboxStore(ref.watch(outboxDirectoryProvider)),
    );

/// Overridable clock, for tests.
final Provider<DateTime Function()> outboxClockProvider =
    Provider<DateTime Function()>((Ref ref) => DateTime.now);

class PrescriptionOutboxController extends Notifier<OutboxState> {
  Timer? _wake;
  bool _sending = false;
  bool _disposed = false;
  final Random _random = Random();

  PrescriptionOutboxStore get _store =>
      ref.read(prescriptionOutboxStoreProvider);
  DateTime _now() => ref.read(outboxClockProvider)();

  @override
  OutboxState build() {
    ref.onDispose(() {
      _disposed = true;
      _wake?.cancel();
    });
    // A queued file belongs to the account that sent it: on a shared phone,
    // leaving it for the next person is a leak.
    ref.read(sessionCleanupProvider).register(clearAll);
    // Signing in (or a session restored at launch) is when sending can start.
    ref.listen<AuthState>(authControllerProvider, (AuthState? _, AuthState n) {
      if (n.isAuthenticated) unawaited(_pump());
    });
    unawaited(_load());
    return const OutboxState();
  }

  Future<void> _load() async {
    List<OutboxJob> jobs;
    try {
      jobs = await _store.load();
    } catch (_) {
      jobs = <OutboxJob>[];
    }
    if (_disposed) return;
    state = OutboxState(
      loaded: true,
      delivered: state.delivered,
      items: <OutboxItem>[
        // Anything queued during this launch, before the file was read.
        ...state.items,
        for (final OutboxJob j in jobs)
          if (state.find(j.id) == null)
            OutboxItem(
              job: j,
              status: j.failure == null
                  ? OutboxStatus.waiting
                  : OutboxStatus.failed,
              message: j.failure,
            ),
      ],
    );
    unawaited(_pump());
  }

  /// Queues [scan] for the signed-in customer and starts sending. Returns the
  /// job id. Throws when there is no session or the file cannot be copied;
  /// the caller keeps the file on screen and says so.
  Future<String> enqueue(
    ScanFile scan, {
    PrescriptionMeasurements measurements = PrescriptionMeasurements.empty,
  }) async {
    final String? userId = ref.read(authControllerProvider).user?.id;
    if (userId == null) {
      throw StateError('Sign in to send a prescription.');
    }
    final String id =
        '${_now().microsecondsSinceEpoch}-${_random.nextInt(1 << 32)}';
    final String path = await _store.keep(scan, id);
    final OutboxJob job = OutboxJob(
      id: id,
      userId: userId,
      filePath: path,
      mime: scan.mime,
      bytes: scan.bytes,
      createdAt: _now(),
      measurements: measurements,
    );
    state = OutboxState(
      loaded: state.loaded,
      delivered: state.delivered,
      items: <OutboxItem>[
        ...state.items,
        OutboxItem(job: job),
      ],
    );
    await _persist();
    unawaited(_pump());
    return id;
  }

  /// App back on screen or connection back: anything waiting goes now.
  void resume() {
    state = OutboxState(
      loaded: state.loaded,
      delivered: state.delivered,
      items: <OutboxItem>[
        for (final OutboxItem i in state.items)
          i.status == OutboxStatus.retrying
              ? i.copyWith(status: OutboxStatus.waiting, clearNextAttempt: true)
              : i,
      ],
    );
    unawaited(_pump());
  }

  /// Tries a failed or waiting job again straight away.
  Future<void> retry(String id) async {
    final OutboxItem? item = state.find(id);
    if (item == null || item.status == OutboxStatus.sending) return;
    _replace(
      OutboxItem(job: item.job.copyWith(attempts: 0, clearFailure: true)),
    );
    await _persist();
    unawaited(_pump());
  }

  /// Drops a job and its file. Not while it is on the wire.
  Future<void> remove(String id) async {
    final OutboxItem? item = state.find(id);
    if (item == null || item.status == OutboxStatus.sending) return;
    state = OutboxState(
      loaded: state.loaded,
      delivered: state.delivered,
      items: <OutboxItem>[
        for (final OutboxItem i in state.items)
          if (i.job.id != id) i,
      ],
    );
    await _store.discard(item.job);
    await _persist();
  }

  /// Sign-out and account deletion: every file and the list go.
  Future<void> clearAll() async {
    _wake?.cancel();
    if (!_disposed) {
      state = OutboxState(loaded: state.loaded);
    }
    try {
      await _store.clear();
    } catch (_) {
      // Best effort; the folder is private to the app either way.
    }
  }

  Future<void> _pump() async {
    if (_sending || _disposed) return;
    final AuthState auth = ref.read(authControllerProvider);
    final String? userId = auth.user?.id;
    if (!auth.isAuthenticated || userId == null) return;

    final DateTime now = _now();
    OutboxItem? next;
    for (final OutboxItem i in state.items) {
      if (i.job.userId != userId) continue;
      if (i.status == OutboxStatus.failed) continue;
      if (i.nextAttempt != null && i.nextAttempt!.isAfter(now)) continue;
      next = i;
      break;
    }
    if (next == null) {
      _scheduleWake(userId);
      return;
    }

    _sending = true;
    final OutboxJob job = next.job;
    _replace(
      next.copyWith(
        status: OutboxStatus.sending,
        sent: 0,
        clearNextAttempt: true,
        clearMessage: true,
      ),
    );
    try {
      await ref
          .read(prescriptionsRepositoryProvider)
          .upload(
            scan: job.scan,
            measurements: job.measurements,
            // The job's own id, kept with it on the phone: a scan whose answer
            // was lost is stored once, even when it goes again after a relaunch.
            requestId: job.id,
            onProgress: (int sent, int _) {
              final OutboxItem? live = state.find(job.id);
              if (live != null && !_disposed) {
                _replace(live.copyWith(sent: sent));
              }
            },
          );
      if (_disposed) return;
      state = OutboxState(
        loaded: state.loaded,
        delivered: <String>{...state.delivered, job.id},
        items: <OutboxItem>[
          for (final OutboxItem i in state.items)
            if (i.job.id != job.id) i,
        ],
      );
      await _store.discard(job);
      await _persist();
      ref.invalidate(prescriptionsProvider);
    } on ApiException catch (e) {
      if (_disposed || state.find(job.id) == null) return;
      if (e.isRetryable || e.isUnauthorized) {
        _scheduleRetry(job, network: e.isNetwork);
      } else {
        _replace(
          OutboxItem(
            job: job.copyWith(failure: e.message),
            status: OutboxStatus.failed,
            message: e.message,
          ),
        );
      }
      await _persist();
    } catch (_) {
      if (_disposed || state.find(job.id) == null) return;
      _scheduleRetry(job, network: true);
      await _persist();
    } finally {
      _sending = false;
      if (!_disposed) unawaited(_pump());
    }
  }

  void _scheduleRetry(OutboxJob job, {required bool network}) {
    final int attempts = job.attempts + 1;
    final Duration delay =
        kOutboxBackoff[min(attempts, kOutboxBackoff.length) - 1];
    _replace(
      OutboxItem(
        job: job.copyWith(attempts: attempts),
        status: OutboxStatus.retrying,
        nextAttempt: _now().add(delay),
        message: network
            ? 'Waiting for a connection. It will send by itself.'
            : 'Our server did not answer. Trying again shortly.',
      ),
    );
  }

  /// Wakes for the earliest retry still in the future.
  void _scheduleWake(String userId) {
    _wake?.cancel();
    DateTime? earliest;
    for (final OutboxItem i in state.items) {
      if (i.job.userId != userId || i.status != OutboxStatus.retrying) continue;
      final DateTime? at = i.nextAttempt;
      if (at != null && (earliest == null || at.isBefore(earliest))) {
        earliest = at;
      }
    }
    if (earliest == null) return;
    final Duration wait = earliest.difference(_now());
    _wake = Timer(wait.isNegative ? Duration.zero : wait, () {
      if (!_disposed) unawaited(_pump());
    });
  }

  void _replace(OutboxItem item) {
    state = OutboxState(
      loaded: state.loaded,
      delivered: state.delivered,
      items: <OutboxItem>[
        for (final OutboxItem i in state.items)
          i.job.id == item.job.id ? item : i,
      ],
    );
  }

  Future<void> _persist() async {
    try {
      await _store.save(<OutboxJob>[
        for (final OutboxItem i in state.items) i.job,
      ]);
    } catch (_) {
      // The in-memory queue still sends; only a relaunch would lose track.
    }
  }
}

final NotifierProvider<PrescriptionOutboxController, OutboxState>
prescriptionOutboxProvider =
    NotifierProvider<PrescriptionOutboxController, OutboxState>(
      PrescriptionOutboxController.new,
    );
