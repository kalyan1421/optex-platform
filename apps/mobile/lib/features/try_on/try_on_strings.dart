/// Every user-visible string in the try-on slice (see `CatalogStrings`).
class TryOnStrings {
  const TryOnStrings._();

  static const String title = 'Virtual try-on';
  static const String tryOn = 'Try on';

  // Intro / privacy (shown before the OS camera prompt)
  static const String introTitle = 'Try frames on with your camera';
  static const String introBody =
      'We will ask for permission to use your camera. Your camera feed and any '
      'photo you choose are processed on your device. Nothing is uploaded or '
      'stored.';
  static const String useCamera = 'Use my camera';
  static const String usePhoto = 'Use a photo instead';

  // Camera problems
  static const String cameraDeniedTitle = 'Camera access is off';
  static const String cameraDeniedBody =
      'You can still try frames on: pick a clear, front-facing photo of your '
      'face. To use the live camera, allow camera access for OPTEX in your '
      'phone settings.';
  static const String cameraUnavailableTitle = 'No camera available';
  static const String cameraUnavailableBody =
      'We could not start a front camera on this device. Pick a photo of your '
      'face instead.';
  static const String pickPhoto = 'Pick a photo';
  static const String tryCameraAgain = 'Try the camera again';

  // Live state
  static const String lookAtCamera = 'Look straight at the camera';
  static const String noFaceInPhoto =
      'We could not find a face in that photo. Try a clear, front-facing one.';
  static const String detecting = 'Finding your face…';
  static const String overlayFailed =
      'This frame could not be loaded. Check your connection.';

  // Controls
  static const String size = 'Size';
  static const String share = 'Share';
  static const String snapshotFailed =
      'Could not take the snapshot. Hold still with your face in view and try again.';
  static const String shareText = 'Trying on frames from OPTEX Opticians';
  static const String switchToPhoto = 'Use a photo';
  static const String switchToCamera = 'Use camera';
  static const String productUnavailable = 'Price and ordering unavailable';
  static const String addToCart = 'Add to cart';

  static const String disclaimer =
      'Processed on your device; nothing is uploaded. The overlay is a guide to '
      'style and proportion. For an exact fit, book an eye test and fitting in '
      'branch.';
}
