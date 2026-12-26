import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/auth/auth_models.dart';
import 'package:optex_mobile/core/network/api_exception.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/features/clinical/data/prescription_outbox_store.dart';
import 'package:optex_mobile/features/clinical/data/prescriptions_repository.dart';
import 'package:optex_mobile/features/clinical/domain/prescription.dart';
import 'package:optex_mobile/features/clinical/domain/scan_file.dart';
import 'package:optex_mobile/features/clinical/state/clinical_providers.dart';
import 'package:optex_mobile/features/clinical/state/prescription_outbox.dart';

/// Answers each upload with the next scripted result: null succeeds, an
/// exception is thrown.
class _ScriptedRepo implements PrescriptionsRepository {
  _ScriptedRepo([List<Object?> script = const <Object?>[]])
    : _script = <Object?>[...script];

  final List<Object?> _script;
  final List<OutboxJob> _unused = <OutboxJob>[];
  int calls = 0;
  final List<String> sentPaths = <String>[];
  final List<String?> requestIds = <String?>[];

  @override
  Future<Prescription> upload({
    required ScanFile scan,
    PrescriptionMeasurements measurements = PrescriptionMeasurements.empty,
    String? orderId,
    void Function(int sent, int total)? onProgress,
    String? requestId,
  }) async {
    calls++;
    requestIds.add(requestId);
    sentPaths.add(scan.path);
    final Object? next = _script.isEmpty ? null : _script.removeAt(0);
    if (next != null) throw next;
    onProgress?.call(scan.bytes, scan.bytes);
    return Prescription(
      id: 'rx-$calls',
      status: PrescriptionStatus.pending,
      createdAt: DateTime.utc(2026, 12, 10),
    );
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => _unused;
}

class _SignedInAs extends AuthController {
  _SignedInAs(this.id);
  final String id;

  @override
  AuthState build() => AuthState(
    status: AuthStatus.authenticated,
    user: AuthUser(id: id),
  );
}

const ApiException _offline = ApiException(
  message: 'No connection',
  isNetwork: true,
);
const ApiException _refused = ApiException(
  message: 'That file is not a prescription we can read.',
  statusCode: 400,
);

Future<void> _settle() async {
  for (int i = 0; i < 20; i++) {
    // Real files are written here; with every suite running at once a bare
    // turn of the event loop was sometimes too short.
    await Future<void>.delayed(const Duration(milliseconds: 5));
  }
}

void main() {
  late Directory root;
  late Directory outboxDir;
  late ScanFile scan;
  final DateTime now = DateTime.utc(2026, 12, 10, 9);

  setUp(() async {
    root = await Directory.systemTemp.createTemp('rx-outbox-test');
    outboxDir = Directory('${root.path}/outbox')..createSync();
    final File picked = File('${root.path}/picked.jpg')
      ..writeAsBytesSync(<int>[0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4]);
    scan = ScanFile(
      path: picked.path,
      bytes: 8,
      mime: ScanMime.jpeg,
      fromCamera: true,
    );
  });

  tearDown(() async {
    if (root.existsSync()) await root.delete(recursive: true);
  });

  ProviderContainer container(_ScriptedRepo repo, {String user = 'u1'}) {
    final ProviderContainer c = ProviderContainer(
      overrides: [
        authControllerProvider.overrideWith(() => _SignedInAs(user)),
        prescriptionsRepositoryProvider.overrideWithValue(repo),
        outboxDirectoryProvider.overrideWithValue(() async => outboxDir),
        outboxClockProvider.overrideWithValue(() => now),
      ],
    );
    addTearDown(c.dispose);
    return c;
  }

  List<String> filesInOutbox() => outboxDir
      .listSync()
      .whereType<File>()
      .map((File f) => f.uri.pathSegments.last)
      // Nor the list itself, half written: it is renamed into place.
      .where((String n) => !n.startsWith('jobs.json'))
      .toList();

  test('a waiting prescription survives the app folder moving', () async {
    // What an app update does on an iPhone.
    final PrescriptionOutboxStore before = PrescriptionOutboxStore(
      () async => outboxDir,
    );
    await before.save(<OutboxJob>[
      OutboxJob(
        id: 'j1',
        userId: 'u1',
        filePath: await before.keep(scan, 'j1'),
        mime: scan.mime,
        bytes: scan.bytes,
        createdAt: now,
      ),
    ]);
    final Directory moved = outboxDir.renameSync('${root.path}/after-update');
    final List<OutboxJob> jobs = await PrescriptionOutboxStore(
      () async => moved,
    ).load();
    expect(jobs.single.filePath, startsWith(moved.path));
    outboxDir = moved;
  });

  test('a queued prescription is sent and its copy removed', () async {
    final _ScriptedRepo repo = _ScriptedRepo();
    final ProviderContainer c = container(repo);
    c.read(prescriptionOutboxProvider);
    await _settle();

    final String id = await c
        .read(prescriptionOutboxProvider.notifier)
        .enqueue(scan);
    await _settle();

    final OutboxState state = c.read(prescriptionOutboxProvider);
    expect(repo.calls, 1);
    expect(state.items, isEmpty);
    expect(state.delivered, contains(id));
    expect(filesInOutbox(), isEmpty);
    // The customer's own picked file is untouched; only the copy goes.
    expect(File(scan.path).existsSync(), isTrue);
  });

  test('no connection: it waits and keeps the file for later', () async {
    final _ScriptedRepo repo = _ScriptedRepo(<Object?>[_offline]);
    final ProviderContainer c = container(repo);
    c.read(prescriptionOutboxProvider);
    await _settle();

    final String id = await c
        .read(prescriptionOutboxProvider.notifier)
        .enqueue(scan);
    await _settle();

    final OutboxItem item = c.read(prescriptionOutboxProvider).find(id)!;
    expect(item.status, OutboxStatus.retrying);
    expect(item.job.attempts, 1);
    expect(item.nextAttempt, now.add(kOutboxBackoff.first));
    expect(item.message, contains('connection'));
    expect(filesInOutbox(), hasLength(1));

    // Back online (or back on screen): it goes straight away.
    c.read(prescriptionOutboxProvider.notifier).resume();
    await _settle();
    expect(repo.calls, 2);
    expect(c.read(prescriptionOutboxProvider).items, isEmpty);
  });

  test('a refusal stops retrying until the customer asks', () async {
    final _ScriptedRepo repo = _ScriptedRepo(<Object?>[_refused]);
    final ProviderContainer c = container(repo);
    c.read(prescriptionOutboxProvider);
    await _settle();

    final String id = await c
        .read(prescriptionOutboxProvider.notifier)
        .enqueue(scan);
    await _settle();

    final OutboxItem item = c.read(prescriptionOutboxProvider).find(id)!;
    expect(item.status, OutboxStatus.failed);
    expect(item.message, _refused.message);

    c.read(prescriptionOutboxProvider.notifier).resume();
    await _settle();
    expect(repo.calls, 1, reason: 'resume must not resend a refused file');

    await c.read(prescriptionOutboxProvider.notifier).retry(id);
    await _settle();
    expect(repo.calls, 2);
    expect(c.read(prescriptionOutboxProvider).find(id), isNull);
  });

  test(
    'a file queued before the app closed is sent at the next launch',
    () async {
      final _ScriptedRepo lost = _ScriptedRepo(<Object?>[_offline]);
      final ProviderContainer first = container(lost);
      first.read(prescriptionOutboxProvider);
      await _settle();
      final String id = await first
          .read(prescriptionOutboxProvider.notifier)
          .enqueue(scan);
      await _settle();
      first.dispose();

      final _ScriptedRepo repo = _ScriptedRepo();
      final ProviderContainer second = container(repo);
      second.read(prescriptionOutboxProvider);
      await _settle();

      expect(repo.calls, 1);
      // The first try may have arrived although nobody heard. Under the same
      // id, the server stores it once.
      expect(lost.requestIds, <String>[id]);
      expect(repo.requestIds, <String>[id]);
      expect(second.read(prescriptionOutboxProvider).items, isEmpty);
      expect(filesInOutbox(), isEmpty);
    },
  );

  test("another account's queued file is never sent", () async {
    final ProviderContainer first = container(
      _ScriptedRepo(<Object?>[_offline]),
      user: 'u2',
    );
    first.read(prescriptionOutboxProvider);
    await _settle();
    await first.read(prescriptionOutboxProvider.notifier).enqueue(scan);
    await _settle();
    first.dispose();

    final _ScriptedRepo repo = _ScriptedRepo();
    final ProviderContainer second = container(repo, user: 'u1');
    second.read(prescriptionOutboxProvider);
    await _settle();

    expect(repo.calls, 0);
    expect(second.read(prescriptionOutboxProvider).forUser('u1'), isEmpty);
  });

  test('sign-out clears every queued file', () async {
    final ProviderContainer c = container(_ScriptedRepo(<Object?>[_offline]));
    c.read(prescriptionOutboxProvider);
    await _settle();
    await c.read(prescriptionOutboxProvider.notifier).enqueue(scan);
    await _settle();
    expect(filesInOutbox(), hasLength(1));

    await c.read(sessionCleanupProvider).runAll();

    expect(c.read(prescriptionOutboxProvider).items, isEmpty);
    expect(outboxDir.listSync(), isEmpty);
  });

  test('jobs survive a round trip through disk', () async {
    final PrescriptionOutboxStore store = PrescriptionOutboxStore(
      () async => outboxDir,
    );
    final String path = await store.keep(scan, 'j1');
    final OutboxJob job = OutboxJob(
      id: 'j1',
      userId: 'u1',
      filePath: path,
      mime: ScanMime.jpeg,
      bytes: 8,
      createdAt: now,
      measurements: const PrescriptionMeasurements(sphereOd: -1.25, axisOs: 90),
      attempts: 2,
    );
    await store.save(<OutboxJob>[job]);

    final List<OutboxJob> back = await store.load();
    expect(back, hasLength(1));
    expect(back.single.measurements.sphereOd, -1.25);
    expect(back.single.measurements.axisOs, 90);
    expect(back.single.attempts, 2);
    expect(back.single.mime, ScanMime.jpeg);
  });
}
