import 'dart:convert';
import 'dart:io';

import '../domain/prescription.dart';
import '../domain/scan_file.dart';

/// One prescription waiting to be sent, as written to disk.
///
/// The file itself is copied into the outbox folder when the customer taps
/// Send, so it survives the picker's temporary file being cleaned up and the
/// app being closed. [userId] is the account it was sent from: a job is only
/// ever uploaded under that account, and signing out clears the outbox.
class OutboxJob {
  const OutboxJob({
    required this.id,
    required this.userId,
    required this.filePath,
    required this.mime,
    required this.bytes,
    required this.createdAt,
    this.measurements = PrescriptionMeasurements.empty,
    this.attempts = 0,
    this.failure,
  });

  final String id;
  final String userId;
  final String filePath;
  final ScanMime mime;
  final int bytes;
  final DateTime createdAt;
  final PrescriptionMeasurements measurements;

  /// Failed attempts so far, for the retry delay.
  final int attempts;

  /// Set when the server refused the file for a reason retrying cannot fix
  /// (a 4xx). The job stays until the customer retries or removes it.
  final String? failure;

  ScanFile get scan =>
      ScanFile(path: filePath, bytes: bytes, mime: mime, fromCamera: false);

  /// This job with its file looked for in [folder]. An iPhone gives the app a
  /// new folder path on every update, so the path saved before is dead while
  /// the file itself has moved along.
  OutboxJob keptIn(String folder) =>
      copyWith(filePath: '$folder/${filePath.split('/').last}');

  OutboxJob copyWith({
    String? filePath,
    int? attempts,
    String? failure,
    bool clearFailure = false,
  }) => OutboxJob(
    id: id,
    userId: userId,
    filePath: filePath ?? this.filePath,
    mime: mime,
    bytes: bytes,
    createdAt: createdAt,
    measurements: measurements,
    attempts: attempts ?? this.attempts,
    failure: clearFailure ? null : (failure ?? this.failure),
  );

  Map<String, Object?> toJson() => <String, Object?>{
    'id': id,
    'userId': userId,
    'filePath': filePath,
    'mime': mime.name,
    'bytes': bytes,
    'createdAt': createdAt.toUtc().toIso8601String(),
    'attempts': attempts,
    'failure': failure,
    'measurements': <String, Object?>{
      'sphereOd': measurements.sphereOd,
      'sphereOs': measurements.sphereOs,
      'cylOd': measurements.cylOd,
      'cylOs': measurements.cylOs,
      'axisOd': measurements.axisOd,
      'axisOs': measurements.axisOs,
      'pd': measurements.pd,
    },
  };

  /// Null for a row that cannot be read back (an older or damaged file);
  /// the caller drops it.
  static OutboxJob? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final Object? id = raw['id'];
    final Object? userId = raw['userId'];
    final Object? filePath = raw['filePath'];
    final Object? bytes = raw['bytes'];
    final DateTime? createdAt = DateTime.tryParse('${raw['createdAt']}');
    ScanMime? mime;
    for (final ScanMime m in ScanMime.values) {
      if (m.name == raw['mime']) mime = m;
    }
    if (id is! String ||
        userId is! String ||
        filePath is! String ||
        bytes is! int ||
        createdAt == null ||
        mime == null) {
      return null;
    }
    final Object? m = raw['measurements'];
    double? d(Object? v) => v is num ? v.toDouble() : null;
    int? i(Object? v) => v is num ? v.toInt() : null;
    final PrescriptionMeasurements measurements = m is Map
        ? PrescriptionMeasurements(
            sphereOd: d(m['sphereOd']),
            sphereOs: d(m['sphereOs']),
            cylOd: d(m['cylOd']),
            cylOs: d(m['cylOs']),
            axisOd: i(m['axisOd']),
            axisOs: i(m['axisOs']),
            pd: d(m['pd']),
          )
        : PrescriptionMeasurements.empty;
    final Object? attempts = raw['attempts'];
    final Object? failure = raw['failure'];
    return OutboxJob(
      id: id,
      userId: userId,
      filePath: filePath,
      mime: mime,
      bytes: bytes,
      createdAt: createdAt,
      measurements: measurements,
      attempts: attempts is int ? attempts : 0,
      failure: failure is String ? failure : null,
    );
  }
}

/// Keeps the outbox on disk: a copy of each file plus `jobs.json`, in one
/// folder of the app's private storage.
///
/// Every method is safe to call when the folder is missing or unreadable; a
/// store that cannot be read is an empty outbox, never a crash.
class PrescriptionOutboxStore {
  PrescriptionOutboxStore(this._directory);

  /// Resolves (and creates) the outbox folder.
  final Future<Directory> Function() _directory;

  Future<File> _index() async => File('${(await _directory()).path}/jobs.json');

  /// Jobs whose file is still there, oldest first.
  Future<List<OutboxJob>> load() async {
    final File index = await _index();
    if (!index.existsSync()) return <OutboxJob>[];
    final Object? decoded = jsonDecode(await index.readAsString());
    if (decoded is! List) return <OutboxJob>[];
    final String folder = index.parent.path;
    final List<OutboxJob> jobs = <OutboxJob>[
      for (final Object? row in decoded)
        if (OutboxJob.fromJson(row)?.keptIn(folder) case final OutboxJob job
            when File(job.filePath).existsSync())
          job,
    ]..sort((OutboxJob a, OutboxJob b) => a.createdAt.compareTo(b.createdAt));
    return jobs;
  }

  /// Writes the whole list. Written to a temporary file and renamed, so a
  /// crash mid-write leaves the previous list rather than half of one.
  Future<void> save(List<OutboxJob> jobs) async {
    final File index = await _index();
    final File tmp = File('${index.path}.tmp');
    await tmp.writeAsString(
      jsonEncode(<Object?>[for (final OutboxJob j in jobs) j.toJson()]),
      flush: true,
    );
    await tmp.rename(index.path);
  }

  /// Copies the picked file into the outbox and returns the copy's path.
  Future<String> keep(ScanFile scan, String id) async {
    final Directory dir = await _directory();
    final String path = '${dir.path}/$id.${scan.mime.extension}';
    await scan.file.copy(path);
    return path;
  }

  /// Deletes a job's file. A missing file is already the goal.
  Future<void> discard(OutboxJob job) async {
    try {
      await File(job.filePath).delete();
    } on FileSystemException {
      // Already gone.
    }
  }

  /// Removes every file and the list (sign-out, account deletion).
  Future<void> clear() async {
    final Directory dir = await _directory();
    if (!dir.existsSync()) return;
    await for (final FileSystemEntity e in dir.list()) {
      try {
        await e.delete(recursive: true);
      } on FileSystemException {
        // Best effort: the next clear or upload will catch up.
      }
    }
  }
}
