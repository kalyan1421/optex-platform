import 'domain/face_fit.dart';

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
  static const String photosBlocked =
      'We could not open your photos. Allow photo access for OPTEX in your '
      'phone settings, then try again.';

  // Live state
  static const String lookAtCamera = 'Look straight at the camera';
  static const String noFaceInPhoto =
      'We could not find a face in that photo. Try a clear, front-facing one.';
  static const String detecting = 'Finding your face…';
  static const String overlayFailed =
      'This frame could not be loaded. Check your connection.';

  // Controls
  static const String share = 'Share';
  static const String snapshotFailed =
      'Could not take the snapshot. Hold still with your face in view and try again.';
  static const String shareText = 'Trying on frames from OPTEX Opticians';
  static const String switchToPhoto = 'Use a photo';
  static const String switchToCamera = 'Use camera';
  static const String productUnavailable = 'Price and ordering unavailable';
  static const String addToCart = 'Add to cart';
  static const String seeDetails = 'See details';
  static const String chooseFrame = 'Choose frame';
  static const String back = 'Back';
  static const String bag = 'Bag';
  static const String frameSize = 'Frame size';

  // Tools beside the live picture
  static const String toolFace = 'Face shape';
  static const String toolFit = 'My fit';
  static const String toolHide = 'Hide frame';
  static const String toolShow = 'Show frame';
  static const String toolSimilar = 'Similar';
  static const String toolForYou = 'For you';
  static const String viewProduct = 'View product';
  static const String showAll = 'Show all frames';
  static const String similarTitle = 'Similar styles';
  static const String forYouTitle = 'Best fit for you';
  static const String noneFit =
      'None of our measured frames is a close fit. Visit a branch and we will '
      'help you find one.';
  static const String measureFirst =
      'Look straight at the camera for a moment so we can measure your face.';
  static const String liveNote =
      'Processed on your phone; nothing is uploaded. A guide only: get fitted '
      'in branch.';

  // Fit
  static const String measuring = 'Look straight to measure fit';
  static const String sizeNotListed = 'Size not listed';
  static String fitLabel(FitLevel level) => switch (level) {
    FitLevel.best => 'Best fit',
    FitLevel.good => 'Good fit',
    FitLevel.tooWide => 'Too wide',
    FitLevel.tooNarrow => 'Too narrow',
  };
  static const String myFitTitle = 'My fit';
  static const String reset = 'Reset';
  static const String normal = 'Normal';
  static const String realSize = 'Real size';
  static const String pupilDistance = 'Distance between pupils (PD)';
  static const String pupilHint =
      'Your PD is often on your prescription. Not sure? Leave it at 63 mm, '
      'which is usual for adults.';
  static const String noseHeight = 'Height on the nose';

  // Face shape
  static const String faceNotMeasured = 'Find your face shape';
  static String faceLooks(String shape) => 'Your face looks $shape';
  static String faceDetail(int widthMm, List<String> suits) =>
      'It is about $widthMm mm wide. Frames that often suit it: '
      '${suits.join(', ')}.';
  static const List<String> faceTips = <String>[
    'Look straight at the camera, held at eye level.',
    'Take off any glasses and move hair off your face.',
    'Stand in even light, with your whole face in view.',
  ];
  static const String showForMe = 'Show frames for me';
  static const String measureNow = 'Measure my face';
  static const String measureAgain = 'Measure again';
  static const String faceEstimate =
      'An estimate made on your phone. Nothing is uploaded or stored.';

  // Loading and permission
  static const String loadingFrames = 'Getting the frames ready…';
  static const String startingCamera = 'Starting your camera…';
  static const String openSettings = 'Open settings';
  static const String settingsManual =
      'Open your phone Settings, find OPTEX and allow the camera.';
  static const String noFrames = 'No frames to try on yet';
  static const String noFramesBody =
      'Try-on frames are on their way. In the meantime you can browse every '
      'frame in the shop.';
  static const String browseShop = 'Browse frames';

  static const String disclaimer =
      'Processed on your device; nothing is uploaded. The overlay is a guide to '
      'style and proportion. For an exact fit, book an eye test and fitting in '
      'branch.';
}
