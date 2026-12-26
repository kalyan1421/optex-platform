import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/providers.dart';
import '../data/scan_picker.dart';
import '../domain/prescription.dart';
import '../domain/scan_file.dart';
import 'clinical_providers.dart';
import 'prescription_outbox.dart';

/// The caller's uploaded prescriptions.
///
/// Deliberately NOT auto-disposed. The list is the destination a finished
/// upload returns to, and an auto-disposed provider would be torn down the
/// moment the upload screen covers it and re-fetched on the way back — a
/// visible flash of spinner at exactly the moment the customer wants to see
/// their new row appear.
final FutureProvider<List<Prescription>> prescriptionsProvider =
    FutureProvider<List<Prescription>>((Ref ref) async {
      loadForCustomer(ref, prescriptionsProvider);
      return ref.watch(prescriptionsRepositoryProvider).list();
    });

/// Where an upload has got to.
enum UploadPhase {
  /// Nothing chosen yet.
  idle,

  /// The picker is open.
  picking,

  /// A file is in hand and waiting on the customer to confirm or retake.
  confirming,

  /// Handing the file to the background queue (a quick copy on the phone).
  uploading,

  /// Queued. [PrescriptionUploadState.queuedId] is the outbox job; the done
  /// step follows it until the server has it.
  done,
}

enum _Source { camera, gallery, files }

/// What the customer is blocked by, when they are blocked by a permission.
enum PermissionBlock { none, camera, gallery, both }

/// The upload screen's whole state, in one immutable value.
class PrescriptionUploadState {
  const PrescriptionUploadState({
    this.phase = UploadPhase.idle,
    this.scan,
    this.sent = 0,
    this.total = 0,
    this.error,
    this.uploaded,
    this.queuedId,
    this.block = PermissionBlock.none,
    this.measurements = PrescriptionMeasurements.empty,
    this.measurementsOk = true,
  });

  final UploadPhase phase;
  final ScanFile? scan;
  final int sent;
  final int total;

  /// Customer-safe message. From `ApiException.message` when the server spoke,
  /// written here when it did not.
  final String? error;

  final Prescription? uploaded;

  /// The outbox job this upload became (see `prescription_outbox.dart`).
  final String? queuedId;
  final PermissionBlock block;
  final PrescriptionMeasurements measurements;

  /// False while a typed number cannot be read or cannot be right (SPH 125
  /// for 1.25). The server refuses those, and by then the file is in the
  /// background queue, where the numbers cannot be put right.
  final bool measurementsOk;

  /// 0..1, or null while the total length is still unknown — which is what
  /// tells the progress bar to render indeterminate rather than sit at zero.
  double? get progress {
    if (phase != UploadPhase.uploading) return null;
    if (total <= 0) return null;
    return (sent / total).clamp(0.0, 1.0);
  }

  bool get isBusy =>
      phase == UploadPhase.picking || phase == UploadPhase.uploading;

  PrescriptionUploadState copyWith({
    UploadPhase? phase,
    ScanFile? scan,
    int? sent,
    int? total,
    String? error,
    Prescription? uploaded,
    String? queuedId,
    PermissionBlock? block,
    PrescriptionMeasurements? measurements,
    bool? measurementsOk,
    bool clearScan = false,
    bool clearError = false,
  }) => PrescriptionUploadState(
    phase: phase ?? this.phase,
    scan: clearScan ? null : (scan ?? this.scan),
    sent: sent ?? this.sent,
    total: total ?? this.total,
    error: clearError ? null : (error ?? this.error),
    uploaded: uploaded ?? this.uploaded,
    queuedId: queuedId ?? this.queuedId,
    block: block ?? this.block,
    measurements: measurements ?? this.measurements,
    measurementsOk: measurementsOk ?? this.measurementsOk,
  );
}

/// Drives prescription capture, then hands the file to the background queue.
///
/// Sending is not done here any more: [upload] copies the file into the
/// outbox (`prescription_outbox.dart`), which sends it, retries it and keeps
/// it across a closed app. The provider is still not auto-disposed, so the
/// done step can keep following the queued job if the customer comes back.
class PrescriptionUploadController extends Notifier<PrescriptionUploadState> {
  @override
  PrescriptionUploadState build() {
    ref.watch(customerChangesProvider);
    return const PrescriptionUploadState();
  }

  /// Clears everything — called when the screen is opened fresh, so a previous
  /// session's finished upload is not still on screen.
  void reset() => state = const PrescriptionUploadState();

  void setMeasurements(PrescriptionMeasurements value, {bool ok = true}) =>
      state = state.copyWith(
        measurements: value,
        measurementsOk: ok,
        clearError: ok && !state.measurementsOk,
      );

  /// Drops the chosen file and returns to the source chooser. This is the
  /// "retake" half of the confirm step.
  void discard() => state = const PrescriptionUploadState();

  /// Offers the camera and photos again. Called when the customer comes back
  /// to the app, perhaps from Settings where they have just allowed them.
  void clearBlock() {
    if (state.block == PermissionBlock.none || state.isBusy) return;
    state = state.copyWith(block: PermissionBlock.none, clearError: true);
  }

  Future<void> pickFromCamera() => _pick(_Source.camera);

  Future<void> pickFromGallery() => _pick(_Source.gallery);

  /// A PDF or existing scan from the document picker.
  Future<void> pickFromFiles() => _pick(_Source.files);

  /// One tap from the confirm step back into the same source: the camera
  /// again for a photo just taken, the same picker for a chosen file. If the
  /// customer backs out, they land on the source chooser rather than on the
  /// discarded file.
  Future<void> retake() async {
    final ScanFile? scan = state.scan;
    if (scan == null || state.isBusy) return;
    final _Source source = scan.fromCamera
        ? _Source.camera
        : scan.fromFiles
        ? _Source.files
        : _Source.gallery;
    state = PrescriptionUploadState(measurements: state.measurements);
    await _pick(source);
  }

  /// Crop / rotate the image in hand. Backing out of the editor keeps the
  /// original; a failure keeps it too, with a message.
  Future<void> crop() async {
    final ScanFile? scan = state.scan;
    if (scan == null || !scan.mime.isImage || state.isBusy) return;
    final ScanPickResult result = await ref.read(scanPickerProvider).crop(scan);
    if (!ref.mounted) return;
    if (result.isPicked) {
      state = state.copyWith(scan: result.file, clearError: true);
    } else if (result.failure != ScanPickFailure.cancelled) {
      state = state.copyWith(
        error:
            'That photo could not be edited. You can still send it as it is.',
      );
    }
  }

  Future<void> _pick(_Source source) async {
    if (state.isBusy) return;
    state = state.copyWith(phase: UploadPhase.picking, clearError: true);

    final ScanPicker picker = ref.read(scanPickerProvider);
    final ScanPickResult result = switch (source) {
      _Source.camera => await picker.fromCamera(),
      _Source.gallery => await picker.fromGallery(),
      _Source.files => await picker.fromFiles(),
    };

    if (result.isPicked) {
      state = state.copyWith(
        phase: UploadPhase.confirming,
        scan: result.file,
        block: PermissionBlock.none,
        clearError: true,
      );
      return;
    }

    state = switch (result.failure!) {
      // Backing out of the picker is a decision, not a failure. Returning to
      // idle without a message is the whole handling.
      ScanPickFailure.cancelled || ScanPickFailure.busy => state.copyWith(
        phase: UploadPhase.idle,
        clearError: true,
      ),
      ScanPickFailure.cameraDenied => state.copyWith(
        phase: UploadPhase.idle,
        block: _escalate(PermissionBlock.camera),
        error: 'OPTEX does not have permission to use the camera.',
      ),
      ScanPickFailure.galleryDenied => state.copyWith(
        phase: UploadPhase.idle,
        block: _escalate(PermissionBlock.gallery),
        error: 'OPTEX does not have permission to open your photos.',
      ),
      ScanPickFailure.noCamera => state.copyWith(
        phase: UploadPhase.idle,
        block: _escalate(PermissionBlock.camera),
        error: 'This device has no camera. Choose a photo instead.',
      ),
      ScanPickFailure.unsupportedType => state.copyWith(
        phase: UploadPhase.idle,
        error:
            'That file is not a photo or PDF we can read. '
            'Try a JPG, PNG or PDF of your prescription.',
      ),
      ScanPickFailure.tooLarge => state.copyWith(
        phase: UploadPhase.idle,
        error:
            'That file is larger than 10 MB, even after compressing. '
            'Try photographing the prescription instead of scanning it.',
      ),
      ScanPickFailure.unknown => state.copyWith(
        phase: UploadPhase.idle,
        error: 'That file could not be opened. Please try another.',
      ),
    };
  }

  /// Remembers that BOTH sources are now blocked, rather than overwriting one
  /// refusal with the other. It is the combination that has no way forward and
  /// therefore needs the settings route.
  PermissionBlock _escalate(PermissionBlock next) {
    if (state.block == PermissionBlock.none || state.block == next) return next;
    return PermissionBlock.both;
  }

  /// Queues the confirmed file for sending in the background.
  ///
  /// Returns true once it is queued. Failure (no session, or the copy failed)
  /// leaves the file in hand and the error on screen so the customer can tap
  /// Send again rather than re-photograph anything.
  Future<bool> upload() async {
    final ScanFile? scan = state.scan;
    if (scan == null || state.phase == UploadPhase.uploading) return false;
    if (!state.measurementsOk) {
      state = state.copyWith(
        error:
            'One of the numbers you typed does not look right. Check the ones '
            'marked in red, or clear them.',
      );
      return false;
    }

    state = state.copyWith(
      phase: UploadPhase.uploading,
      sent: 0,
      total: scan.bytes,
      clearError: true,
    );

    try {
      final String id = await ref
          .read(prescriptionOutboxProvider.notifier)
          .enqueue(scan, measurements: state.measurements);
      if (!ref.mounted) return true;
      state = state.copyWith(phase: UploadPhase.done, queuedId: id);
      return true;
    } catch (_) {
      if (!ref.mounted) return false;
      state = state.copyWith(
        phase: UploadPhase.confirming,
        error:
            'That file could not be saved for sending. Please try again, or '
            'choose it again.',
      );
      return false;
    }
  }
}

final NotifierProvider<PrescriptionUploadController, PrescriptionUploadState>
prescriptionUploadControllerProvider =
    NotifierProvider<PrescriptionUploadController, PrescriptionUploadState>(
      PrescriptionUploadController.new,
    );

/// Requests a fresh signed URL for one prescription.
///
/// A family so each prescription gets its own entry, and auto-disposed so the
/// URL is dropped the instant the viewer closes. Both matter: these links are
/// bearer capabilities for a medical record with a 60-second life, and keeping
/// a dead one around only invites something to try to reuse it.
///
/// Re-opening the same prescription re-reads this provider and therefore issues
/// a brand-new URL, which is the required behaviour rather than an accident.
// The family's own type (`FutureProviderFamily`) is not exported by
// `flutter_riverpod`, so this is one of the few places the slice lets the type
// be inferred rather than writing it out.
final prescriptionDownloadProvider = FutureProvider.autoDispose
    .family<SignedDownload, String>(
      (Ref ref, String id) =>
          ref.watch(prescriptionsRepositoryProvider).signedUrl(id),
    );
