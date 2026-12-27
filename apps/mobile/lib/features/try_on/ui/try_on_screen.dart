import 'dart:async';
import 'dart:io';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_mlkit_face_detection/google_mlkit_face_detection.dart'
    show InputImage;
import 'package:image_picker/image_picker.dart';
import 'package:permission_handler/permission_handler.dart' as ph;
import 'package:share_plus/share_plus.dart';

import '../../../core/models/money.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../catalog/domain/product.dart';
import '../../catalog/state/catalog_providers.dart';
import '../../commerce/state/cart_providers.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../data/face_tracker.dart';
import '../data/frame_3d_painter.dart';
import '../data/frame_renderer.dart';
import '../domain/face_fit.dart';
import '../domain/frame_model.dart';
import '../domain/frame_placement.dart';
import '../domain/head_pose.dart';
import '../domain/try_on_asset.dart';
import '../state/try_on_providers.dart';
import '../try_on_strings.dart';
import 'widgets/frame_carousel.dart';
import 'widgets/try_on_tools.dart';
import '../../support/open_route.dart';

/// Which frames the strip shows.
enum _Strip { all, similar, forYou }

/// Straight looks needed to call a face measured, and how often to take one.
const int _looksNeeded = 5;
const Duration _lookGap = Duration(milliseconds: 250);

/// Away this long, the next face may be someone else's.
const Duration _newFaceAfter = Duration(seconds: 3);

enum _Phase { intro, starting, camera, cameraDenied, cameraUnavailable, photo }

/// Live camera frames are analysed at most this often, about as fast as the
/// camera delivers them. A slower phone skips frames by itself: one is only
/// looked at when the last is done.
const Duration _minFrameGap = Duration(milliseconds: 30);

/// How long without a face before the frame is hidden (web: 12 video frames).
const Duration _faceLostAfter = Duration(milliseconds: 400);

/// `/try-on?product=<slug>` — virtual try-on.
///
/// Front camera + on-device ML Kit face detection gives the head's place and
/// direction (`domain/head_pose.dart`), and the frame is drawn on it in 3D
/// (`data/frame_3d_painter.dart`). A privacy note is shown
/// before the OS camera prompt; if the camera is refused or missing, a photo
/// from the gallery is analysed once instead.
class TryOnScreen extends ConsumerStatefulWidget {
  const TryOnScreen({super.key, this.initialSlug});

  final String? initialSlug;

  @override
  ConsumerState<TryOnScreen> createState() => _TryOnScreenState();
}

class _TryOnScreenState extends ConsumerState<TryOnScreen>
    with WidgetsBindingObserver {
  _Phase _phase = _Phase.intro;
  String? _slug;
  FitSettings _fit = const FitSettings();

  /// Drops the frame, to compare with the bare face.
  bool _hidden = false;
  _Strip _strip = _Strip.all;

  /// The frame the "similar" strip was opened from.
  String? _similarTo;

  /// The face, once enough straight looks agree.
  FaceMeasure? _face;
  final List<FaceMeasure> _looks = <FaceMeasure>[];
  DateTime _lastLook = DateTime.fromMillisecondsSinceEpoch(0);

  final Map<String, FrameParts> _overlays = <String, FrameParts>{};
  final Set<String> _overlayFailed = <String>{};
  final Set<String> _overlayLoading = <String>{};

  // Camera
  CameraController? _controller;
  CameraDescription? _camera;
  FaceTracker? _tracker;
  bool _processing = false;

  /// The face as last seen in the live picture, in the preview's pixels.
  EyeObservation? _liveEyes;
  DateTime _lastFrame = DateTime.fromMillisecondsSinceEpoch(0);
  DateTime _lastFace = DateTime.fromMillisecondsSinceEpoch(0);
  bool _resumeCameraOnForeground = false;

  /// Pose in the stage's canvas space (camera preview or photo pixels).
  final ValueNotifier<HeadPose?> _pose = ValueNotifier<HeadPose?>(null);
  final HeadPoseSteadier _steadier = HeadPoseSteadier();
  final Stopwatch _clock = Stopwatch()..start();
  final ValueNotifier<bool?> _faceFound = ValueNotifier<bool?>(null);

  // Photo fallback
  ui.Image? _photo;
  EyeObservation? _photoEyes;
  bool _detectingPhoto = false;

  bool _sharing = false;

  FaceTracker get _faceTracker => _tracker ??= FaceTracker();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _disposeCamera();
    _tracker?.close();
    for (final FrameParts parts in _overlays.values) {
      parts.dispose();
    }
    _photo?.dispose();
    _pose.dispose();
    _faceFound.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // The camera must be released when the app leaves the foreground: iOS
    // and Android both take it back, and holding a dead controller crashes on
    // the next frame.
    if (state == AppLifecycleState.inactive ||
        state == AppLifecycleState.paused) {
      if (_controller != null) {
        _resumeCameraOnForeground = true;
        _disposeCamera();
      }
    } else if (state == AppLifecycleState.resumed &&
        _resumeCameraOnForeground) {
      _resumeCameraOnForeground = false;
      // `starting` too: the phone's own permission question makes the app
      // inactive, so the camera was let go while it was still opening.
      // Restarting only from `camera` left "Starting camera…" up for good.
      if (mounted && (_phase == _Phase.camera || _phase == _Phase.starting)) {
        _startCamera();
      }
    }
  }

  // ── Frames ───────────────────────────────────────────────────────────────

  void _ensureSlug(TryOnManifest manifest) {
    if (_slug != null && manifest.contains(_slug)) return;
    _slug = manifest.contains(widget.initialSlug)
        ? widget.initialSlug
        : (manifest.isEmpty ? null : manifest.slugs.first);
  }

  Future<void> _loadOverlay(TryOnAsset asset) async {
    final String slug = asset.slug;
    // Called from every build, so a frame that failed is left alone until
    // the customer picks it again. It used to be asked for without a pause.
    if (_overlays.containsKey(slug) ||
        _overlayLoading.contains(slug) ||
        _overlayFailed.contains(slug)) {
      return;
    }
    _overlayLoading.add(slug);
    try {
      final Map<String, FrameModel> models = await ref.read(
        frameModelsProvider.future,
      );
      final FrameParts parts = await loadFrameParts(asset, models[slug]);
      if (!mounted) {
        parts.dispose();
        return;
      }
      setState(() => _overlays[slug] = parts);
    } catch (_) {
      if (mounted) setState(() => _overlayFailed.add(slug));
    } finally {
      _overlayLoading.remove(slug);
    }
  }

  // ── Camera ───────────────────────────────────────────────────────────────

  Future<void> _startCamera() async {
    _disposeCamera(); // never hold two controllers (double tap, retry)
    setState(() => _phase = _Phase.starting);
    _pose.value = null;
    _faceFound.value = null;
    try {
      final List<CameraDescription> cameras = await availableCameras();
      if (cameras.isEmpty) {
        if (mounted) setState(() => _phase = _Phase.cameraUnavailable);
        return;
      }
      final CameraDescription camera = cameras.firstWhere(
        (CameraDescription c) => c.lensDirection == CameraLensDirection.front,
        orElse: () => cameras.first,
      );
      final CameraController controller = CameraController(
        camera,
        ResolutionPreset.high,
        enableAudio: false,
        imageFormatGroup: mlKitStreamFormat,
      );
      _controller = controller;
      _camera = camera;
      await controller.initialize();
      if (!mounted || _controller != controller) {
        await controller.dispose();
        return;
      }
      await controller.startImageStream(_onFrame);
      _photo?.dispose();
      _photo = null;
      setState(() => _phase = _Phase.camera);
    } on CameraException catch (e) {
      _disposeCamera();
      if (!mounted) return;
      setState(
        () => _phase = switch (e.code) {
          'CameraAccessDenied' ||
          'CameraAccessDeniedWithoutPrompt' ||
          'CameraAccessRestricted' ||
          'cameraPermission' => _Phase.cameraDenied,
          _ => _Phase.cameraUnavailable,
        },
      );
    } catch (_) {
      _disposeCamera();
      if (mounted) setState(() => _phase = _Phase.cameraUnavailable);
    }
  }

  void _disposeCamera() {
    final CameraController? c = _controller;
    _controller = null;
    if (c == null) return;
    // Fire-and-forget: dispose() stops the stream itself, and awaiting it here
    // would let a late frame arrive on a half-disposed screen.
    if (c.value.isStreamingImages) {
      c.stopImageStream().catchError((Object _) {}).whenComplete(c.dispose);
    } else {
      c.dispose();
    }
  }

  Future<void> _onFrame(CameraImage image) async {
    final DateTime now = DateTime.now();
    if (_processing || now.difference(_lastFrame) < _minFrameGap) return;
    final CameraController? controller = _controller;
    final CameraDescription? camera = _camera;
    if (controller == null || camera == null) return;
    _processing = true;
    _lastFrame = now;
    try {
      final int rotation = streamRotationDegrees(
        camera,
        controller.value.deviceOrientation,
      );
      final InputImage? input = inputImageFromCameraImage(image, rotation);
      if (input == null) return;
      final EyeObservation? eyes = await _faceTracker.process(input);
      if (!mounted || _controller != controller) return;
      final Size? canvas = _previewCanvasSize(controller);
      if (eyes != null && canvas != null) {
        final Size imageSize = Size(
          image.width.toDouble(),
          image.height.toDouble(),
        );
        Offset map(Offset p) => mapImagePoint(
          p,
          imageSize: imageSize,
          canvasSize: canvas,
          rotationDegrees: rotation,
          isIOS: Platform.isIOS,
          frontCamera: camera.lensDirection == CameraLensDirection.front,
        );
        final bool mirrored = isMirrored(
          rotation,
          frontCamera: camera.lensDirection == CameraLensDirection.front,
        );
        if (DateTime.now().difference(_lastFace) > _newFaceAfter) {
          _forgetFace();
        }
        _liveEyes = EyeObservation(
          eyeA: map(eyes.eyeA),
          eyeB: map(eyes.eyeB),
          yawDegrees: mirrored ? -eyes.yawDegrees : eyes.yawDegrees,
          pitchDegrees: eyes.pitchDegrees,
        );
        final HeadPose raw = _poseFrom(
          map(eyes.eyeA),
          map(eyes.eyeB),
          yaw: mirrored ? -eyes.yawDegrees : eyes.yawDegrees,
          pitch: eyes.pitchDegrees,
          longSide: canvas.longestSide,
        );
        _pose.value = _steadier.next(raw, _clock.elapsed);
        _lastFace = DateTime.now();
        _faceFound.value = true;
        if (_face == null &&
            eyes.isStraight &&
            now.difference(_lastLook) >= _lookGap) {
          _lastLook = now;
          final List<Offset> outline = await _faceTracker.outline(input);
          if (!mounted || _controller != controller) return;
          _look(
            FaceMeasure.fromOutline(
              outline.map(map).toList(growable: false),
              map(eyes.eyeA),
              map(eyes.eyeB),
              distanceMm: raw.distanceMm,
            ),
          );
        }
      } else if (DateTime.now().difference(_lastFace) > _faceLostAfter) {
        _pose.value = null;
        _liveEyes = null;
        _faceFound.value = false;
      }
    } catch (e) {
      debugPrint('[try-on] detection error: $e');
    } finally {
      _processing = false;
    }
  }

  HeadPose _poseFrom(
    Offset eyeA,
    Offset eyeB, {
    required double yaw,
    required double pitch,
    required double longSide,
  }) => HeadPose.fromEyes(
    eyeA,
    eyeB,
    yawDegrees: yaw,
    pitchDegrees: pitch,
    longSidePx: longSide,
    eyeDistanceMm: _fit.eyeDistanceMm,
    headScale: _face?.headScale(_fit.eyeDistanceMm) ?? 1,
  );

  void _look(FaceMeasure? look) {
    if (look == null) return;
    _looks.add(look);
    if (_looks.length < _looksNeeded) return;
    setState(() => _face = FaceMeasure.median(_looks));
  }

  void _forgetFace() {
    _looks.clear();
    if (_face == null) return;
    setState(() {
      _face = null;
      if (_strip == _Strip.forYou) _strip = _Strip.all;
    });
  }

  /// The preview in portrait: the plugin reports `previewSize` landscape.
  Size? _previewCanvasSize(CameraController c) {
    final Size? s = c.value.previewSize;
    if (s == null) return null;
    return s.width > s.height ? Size(s.height, s.width) : s;
  }

  // ── Photo fallback ───────────────────────────────────────────────────────

  bool _picking = false;

  Future<void> _pickPhoto() async {
    // A second tap while the photos are opening makes the picker throw.
    if (_picking) return;
    _picking = true;
    final XFile? file;
    try {
      file = await ImagePicker().pickImage(
        source: ImageSource.gallery,
        maxWidth: kSnapshotMaxEdge,
        maxHeight: kSnapshotMaxEdge,
        imageQuality: 92,
      );
    } on PlatformException {
      if (mounted) {
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            const SnackBar(content: Text(TryOnStrings.photosBlocked)),
          );
      }
      return;
    } finally {
      _picking = false;
    }
    if (file == null || !mounted) return;
    _disposeCamera();
    setState(() {
      _phase = _Phase.photo;
      _detectingPhoto = true;
    });
    _pose.value = null;
    _faceFound.value = null;
    try {
      // ML Kit reads the same file, so its points are in this image's pixels.
      final EyeObservation? eyes = await _faceTracker.processFile(file.path);
      final ui.Image photo = await decodeImageFile(file.path);
      if (!mounted) {
        photo.dispose();
        return;
      }
      _photo?.dispose();
      _photo = photo;
      _photoEyes = eyes;
      _forgetFace();
      if (eyes != null && eyes.isStraight) {
        final List<Offset> outline = await _faceTracker.outlineOfFile(
          file.path,
        );
        if (!mounted) return;
        _face = FaceMeasure.fromOutline(
          outline,
          eyes.eyeA,
          eyes.eyeB,
          distanceMm: _poseIn(photo, eyes).distanceMm,
        );
      }
      _pose.value = eyes == null ? null : _poseIn(photo, eyes);
      _faceFound.value = eyes != null;
    } catch (e) {
      debugPrint('[try-on] photo detection error: $e');
      _faceFound.value = false;
    } finally {
      if (mounted) setState(() => _detectingPhoto = false);
    }
  }

  /// The head in a still picture, in that picture's pixels.
  HeadPose _poseIn(ui.Image picture, EyeObservation eyes) => _poseFrom(
    eyes.eyeA,
    eyes.eyeB,
    yaw: eyes.yawDegrees,
    pitch: eyes.pitchDegrees,
    longSide: math.max(picture.width, picture.height).toDouble(),
  );

  // ── Tools ────────────────────────────────────────────────────────────────

  void _setFit(FitSettings next) {
    setState(() => _fit = next);
    // The camera's next frame picks it up; a photo has no next frame.
    final ui.Image? photo = _photo;
    final EyeObservation? eyes = _photoEyes;
    if (_phase == _Phase.photo && photo != null && eyes != null) {
      _pose.value = _poseIn(photo, eyes);
    }
  }

  void _say(String text) => ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text)));

  void _showForYou(TryOnManifest frames) {
    if (_face == null) return _say(TryOnStrings.measureFirst);
    if (_forYou(frames).isEmpty) return _say(TryOnStrings.noneFit);
    setState(() => _strip = _Strip.forYou);
  }

  List<String> _forYou(TryOnManifest frames) => _face == null
      ? const <String>[]
      : recommendedFrames(
          frames.slugs.toList(growable: false),
          ref.read(frameModelsProvider).value ?? const <String, FrameModel>{},
          _face!,
          _fit.eyeDistanceMm,
        );

  Future<void> _openFaceShape(TryOnManifest frames) async {
    final FaceShapeAction? next = await showFaceShapeSheet(
      context,
      face: _face,
      eyeDistanceMm: _fit.eyeDistanceMm,
    );
    if (!mounted) return;
    switch (next) {
      case FaceShapeAction.recommend:
        _showForYou(frames);
      case FaceShapeAction.again when _phase == _Phase.photo:
        await _pickPhoto(); // the same photo would only say the same again
      case FaceShapeAction.again:
        _forgetFace();
      case null:
    }
  }

  List<TryOnTool> _tools(TryOnAsset asset, TryOnManifest frames) {
    final bool drawn = _overlays.containsKey(asset.slug);
    return <TryOnTool>[
      TryOnTool(
        icon: AppIcons.share,
        label: TryOnStrings.share,
        busy: _sharing,
        onTap:
            drawn &&
                !_hidden &&
                (_phase == _Phase.camera || _pose.value != null)
            ? (Rect? origin) => _share(asset, origin)
            : null,
      ),
      TryOnTool(
        icon: PhosphorIconsLight.smiley,
        label: TryOnStrings.toolFace,
        onTap: (_) => _openFaceShape(frames),
      ),
      TryOnTool(
        icon: PhosphorIconsLight.slidersHorizontal,
        label: TryOnStrings.toolFit,
        onTap: (_) => showFitSheet(context, settings: _fit, onChanged: _setFit),
      ),
      TryOnTool(
        icon: _hidden ? PhosphorIconsLight.eye : PhosphorIconsLight.eyeSlash,
        label: _hidden ? TryOnStrings.toolShow : TryOnStrings.toolHide,
        active: _hidden,
        onTap: (_) => setState(() => _hidden = !_hidden),
      ),
      TryOnTool(
        icon: AppIcons.eyeglasses,
        label: TryOnStrings.toolSimilar,
        active: _strip == _Strip.similar,
        onTap: (_) => setState(() {
          _similarTo = asset.slug;
          _strip = _strip == _Strip.similar ? _Strip.all : _Strip.similar;
        }),
      ),
      TryOnTool(
        icon: PhosphorIconsLight.star,
        label: TryOnStrings.toolForYou,
        active: _strip == _Strip.forYou,
        onTap: (_) => _strip == _Strip.forYou
            ? setState(() => _strip = _Strip.all)
            : _showForYou(frames),
      ),
    ];
  }

  // ── Share ────────────────────────────────────────────────────────────────

  Future<void> _share(TryOnAsset asset, Rect? origin) async {
    final FrameParts? parts = _overlays[asset.slug];
    if (_sharing || parts == null) return;
    setState(() => _sharing = true);
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    String? path;
    try {
      path = _phase == _Phase.photo
          ? await _composePhoto(asset, parts)
          : await _composeCameraShot(asset, parts);
      if (path == null) {
        messenger.showSnackBar(
          const SnackBar(content: Text(TryOnStrings.snapshotFailed)),
        );
        return;
      }
      await SharePlus.instance.share(
        ShareParams(
          files: <XFile>[XFile(path, mimeType: 'image/png')],
          // On iOS some apps drop the picture when text comes with it.
          text: Platform.isIOS ? null : TryOnStrings.shareText,
          sharePositionOrigin: origin,
        ),
      );
    } catch (e) {
      debugPrint('[try-on] share error: $e');
      messenger.showSnackBar(
        const SnackBar(content: Text(TryOnStrings.snapshotFailed)),
      );
    } finally {
      if (mounted) setState(() => _sharing = false);
    }
  }

  Future<String?> _composePhoto(TryOnAsset asset, FrameParts parts) async {
    final ui.Image? photo = _photo;
    final HeadPose? pose = _pose.value;
    if (photo == null || pose == null) return null;
    return composeSnapshot(
      base: photo,
      parts: parts,
      asset: asset,
      pose: pose,
      scale: _fit.scale,
      drop: _fit.drop,
    );
  }

  /// Takes a still, finds the face in it again (the still's resolution and
  /// orientation differ from the stream's) and composes the frame onto it.
  /// The saved picture is the un-mirrored view, as phone camera apps save it.
  Future<String?> _composeCameraShot(TryOnAsset asset, FrameParts parts) async {
    final CameraController? c = _controller;
    if (c == null || !c.value.isInitialized) return null;
    if (c.value.isStreamingImages) await c.stopImageStream();
    XFile? shot;
    try {
      shot = await c.takePicture();
      final ui.Image base = await decodeImageFile(shot.path);
      try {
        final EyeObservation? eyes =
            await _eyesInStill(base) ?? _eyesFromPreview(c, base);
        if (eyes == null) return null;
        return await composeSnapshot(
          base: base,
          parts: parts,
          asset: asset,
          pose: _poseIn(base, eyes),
          scale: _fit.scale,
          drop: _fit.drop,
        );
      } finally {
        base.dispose();
      }
    } finally {
      if (shot != null) {
        unawaited(File(shot.path).delete().catchError((Object _) => File('')));
      }
      if (mounted && _controller == c && !c.value.isStreamingImages) {
        try {
          await c.startImageStream(_onFrame);
        } on CameraException catch (e) {
          // The picture is made: do not lose it because the camera did not
          // start again.
          debugPrint('[try-on] stream restart error: $e');
        }
      }
    }
  }

  /// The face in a camera still. A phone saves the still sideways with a note
  /// to turn it, and ML Kit on iOS reads the pixels as they are stored, so it
  /// gets an upright copy: the same pixels the frame is drawn on.
  Future<EyeObservation?> _eyesInStill(ui.Image still) async {
    File? upright;
    try {
      upright = await writeUprightCopy(still);
      return await _faceTracker.processFile(upright.path);
    } catch (e) {
      debugPrint('[try-on] still detection error: $e');
      return null;
    } finally {
      if (upright != null) {
        unawaited(upright.delete().catchError((Object _) => File('')));
      }
    }
  }

  /// Where the face was on screen a moment ago, for a still in which it was
  /// not found again.
  EyeObservation? _eyesFromPreview(CameraController c, ui.Image still) {
    final EyeObservation? live = _liveEyes;
    final Size? canvas = _previewCanvasSize(c);
    if (live == null || canvas == null) return null;
    return eyesOnStill(
      live,
      preview: canvas,
      still: Size(still.width.toDouble(), still.height.toDouble()),
      mirrored: c.description.lensDirection == CameraLensDirection.front,
    );
  }

  // ── Build ────────────────────────────────────────────────────────────────

  void _back() {
    final GoRouter? router = GoRouter.maybeOf(context);
    if (router == null) {
      Navigator.of(context).maybePop();
    } else if (router.canPop()) {
      router.pop();
    } else {
      // Reached by link with nothing underneath: go to the shop rather than
      // leave the customer on a dead end (the same rule as `fallbackBack`).
      router.go(Routes.shop);
    }
  }

  Future<void> _openSettings() async {
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    bool ok;
    try {
      ok = await ph.openAppSettings();
    } catch (_) {
      ok = false;
    }
    if (!ok) {
      messenger.showSnackBar(
        const SnackBar(content: Text(TryOnStrings.settingsManual)),
      );
    }
  }

  /// A face can be on screen, so the tools and the fit are shown.
  bool get _live =>
      _phase == _Phase.camera || (_phase == _Phase.photo && _photo != null);

  @override
  Widget build(BuildContext context) {
    final AsyncValue<TryOnManifest> manifest = ref.watch(tryOnManifestProvider);
    final GoRouter? router = GoRouter.maybeOf(context);

    TryOnAsset? asset;
    final Widget stage;
    switch (manifest) {
      case AsyncData<TryOnManifest>(:final TryOnManifest value)
          when !value.isEmpty:
        _ensureSlug(value);
        asset = value[_slug]!;
        _loadOverlay(asset);
        stage = _stage(asset);
      case AsyncData<TryOnManifest>():
        stage = _LightPanel(
          child: AnimatedEmptyState(
            art: EmptyArt.frames,
            title: TryOnStrings.noFrames,
            message: TryOnStrings.noFramesBody,
            action: FilledButton(
              onPressed: () => context.go(Routes.shop),
              child: const Text(TryOnStrings.browseShop),
            ),
          ),
        );
      case AsyncError<TryOnManifest>(:final Object error):
        stage = _LightPanel(
          child: AppErrorView(
            error: error,
            onRetry: () => ref.invalidate(tryOnManifestProvider),
          ),
        );
      default:
        stage = const _FaceGuide(caption: TryOnStrings.loadingFrames);
    }
    final TryOnAsset? current = asset;
    final TryOnManifest? frames = manifest.value;
    // Held sideways, a phone has no height for the frames under the picture:
    // they covered the camera button. They go beside it instead.
    final Size screen = MediaQuery.sizeOf(context);
    final bool sideways = screen.width > screen.height && screen.height < 600;
    final bool live = _live && current != null && frames != null;
    final Widget? panel = current == null || frames == null
        ? null
        : _framePanel(current, frames, live: live, sideways: sideways);

    return PopScope(
      canPop: router == null || router.canPop(),
      onPopInvokedWithResult: (bool didPop, Object? _) {
        if (!didPop) router?.go(Routes.shop);
      },
      child: AnnotatedRegion<SystemUiOverlayStyle>(
        // Android otherwise lays a pale strip behind its own buttons.
        value: SystemUiOverlayStyle.light.copyWith(
          systemNavigationBarColor: Colors.transparent,
          systemNavigationBarContrastEnforced: false,
        ),
        child: Scaffold(
          backgroundColor: AppColors.darkBackground,
          body: Flex(
            direction: sideways ? Axis.horizontal : Axis.vertical,
            children: <Widget>[
              Expanded(
                child: Stack(
                  fit: StackFit.expand,
                  children: <Widget>[
                    stage,
                    // A soft scrim so the top bar reads over a bright room.
                    const Positioned(
                      left: 0,
                      right: 0,
                      top: 0,
                      height: 120,
                      child: IgnorePointer(child: _TopScrim()),
                    ),
                    Positioned.fill(
                      child: Column(
                        children: <Widget>[
                          SafeArea(
                            bottom: false,
                            right: !sideways,
                            child: _TopBar(
                              onBack: _back,
                              modeSwitch:
                                  _phase == _Phase.camera ||
                                      _phase == _Phase.photo
                                  ? (
                                      _phase == _Phase.photo,
                                      _phase == _Phase.photo
                                          ? _startCamera
                                          : _pickPhoto,
                                    )
                                  : null,
                            ),
                          ),
                          if (live)
                            Expanded(
                              child: Row(
                                children: <Widget>[
                                  Expanded(child: _fitChip(current)),
                                  ToolRail(tools: _tools(current, frames)),
                                ],
                              ),
                            ),
                          if (live && !sideways) panel!,
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              if (panel != null && (!live || sideways)) panel,
            ],
          ),
        ),
      ),
    );
  }

  Widget _framePanel(
    TryOnAsset asset,
    TryOnManifest frames, {
    required bool live,
    required bool sideways,
  }) {
    final Map<String, FrameModel> models =
        ref.watch(frameModelsProvider).value ?? const <String, FrameModel>{};
    final List<String> all = frames.slugs.toList(growable: false);
    final List<String> shown = switch (live ? _strip : _Strip.all) {
      _Strip.all => all,
      _Strip.similar => similarFrames(all, _similarTo ?? asset.slug),
      _Strip.forYou => _forYou(frames),
    };
    final double? face = _face?.widthMm(_fit.eyeDistanceMm);
    return _FramePanel(
      sideways: sideways,
      live: live,
      assets: <TryOnAsset>[for (final String s in shown) ?frames[s]],
      bundled: models.keys.toSet(),
      fits: !live || face == null
          ? null
          : <String, FrameFit>{
              for (final String s in shown) s: ?FrameFit.of(models[s], face),
            },
      heading: !live
          ? null
          : switch (_strip) {
              _Strip.all => null,
              _Strip.similar => TryOnStrings.similarTitle,
              _Strip.forYou => TryOnStrings.forYouTitle,
            },
      onShowAll: () => setState(() => _strip = _Strip.all),
      asset: asset,
      onSelect: (String slug) => setState(() {
        _slug = slug;
        _hidden = false;
        _overlayFailed.remove(slug);
      }),
    );
  }

  Widget _fitChip(TryOnAsset asset) => Align(
    alignment: Alignment.topLeft,
    child: Padding(
      padding: const EdgeInsets.all(AppSpacing.sm),
      child: ValueListenableBuilder<bool?>(
        valueListenable: _faceFound,
        builder: (BuildContext context, bool? found, _) => found != true
            ? const SizedBox.shrink()
            : FitChip(
                measured: _face != null,
                fit: _face == null
                    ? null
                    : FrameFit.of(
                        ref.watch(frameModelsProvider).value?[asset.slug],
                        _face!.widthMm(_fit.eyeDistanceMm),
                      ),
              ),
      ),
    ),
  );

  Widget _stage(TryOnAsset asset) {
    return switch (_phase) {
      _Phase.intro => _Notice(
        art: const _DottedOval(
          size: Size(108, 136),
          child: Icon(
            PhosphorIconsLight.eyeglasses,
            size: 44,
            color: AppColors.lightBackground,
          ),
        ),
        title: TryOnStrings.introTitle,
        body: TryOnStrings.introBody,
        primary: (TryOnStrings.useCamera, _startCamera),
        secondary: (TryOnStrings.usePhoto, _pickPhoto),
      ),
      _Phase.starting => const _FaceGuide(caption: TryOnStrings.startingCamera),
      _Phase.cameraDenied => _Notice(
        art: const _GlyphDisc(icon: PhosphorIconsLight.cameraSlash),
        title: TryOnStrings.cameraDeniedTitle,
        body: TryOnStrings.cameraDeniedBody,
        primary: (TryOnStrings.openSettings, _openSettings),
        secondary: (TryOnStrings.pickPhoto, _pickPhoto),
        tertiary: (TryOnStrings.tryCameraAgain, _startCamera),
      ),
      _Phase.cameraUnavailable => _Notice(
        art: const _GlyphDisc(icon: PhosphorIconsLight.cameraSlash),
        title: TryOnStrings.cameraUnavailableTitle,
        body: TryOnStrings.cameraUnavailableBody,
        primary: (TryOnStrings.pickPhoto, _pickPhoto),
        secondary: (TryOnStrings.tryCameraAgain, _startCamera),
      ),
      _Phase.camera => _cameraStage(asset),
      _Phase.photo => _photoStage(asset),
    };
  }

  Widget _overlayLayer(TryOnAsset asset) => CustomPaint(
    painter: _FramePainter(
      parts: _hidden ? null : _overlays[asset.slug],
      asset: asset,
      scale: _fit.scale,
      drop: _fit.drop,
      pose: _pose,
    ),
  );

  Widget _cameraStage(TryOnAsset asset) {
    final CameraController? c = _controller;
    if (c == null || !c.value.isInitialized) {
      return const _FaceGuide(caption: TryOnStrings.startingCamera);
    }
    final Size canvas = _previewCanvasSize(c) ?? const Size(720, 1280);
    return Stack(
      fit: StackFit.expand,
      children: <Widget>[
        ClipRect(
          child: FittedBox(
            fit: BoxFit.cover,
            child: SizedBox(
              width: canvas.width,
              height: canvas.height,
              child: Stack(
                fit: StackFit.expand,
                children: <Widget>[CameraPreview(c), _overlayLayer(asset)],
              ),
            ),
          ),
        ),
        // Until a face is found, a dotted oval shows where to put it.
        IgnorePointer(
          child: ValueListenableBuilder<bool?>(
            valueListenable: _faceFound,
            builder: (BuildContext context, bool? found, _) => AnimatedOpacity(
              opacity: found == true ? 0 : 1,
              duration: MediaQuery.disableAnimationsOf(context)
                  ? Duration.zero
                  : AppMotion.medium,
              child: const Align(
                alignment: Alignment(0, -0.2),
                child: _DottedOval(size: Size(220, 290)),
              ),
            ),
          ),
        ),
        _statusBanner(asset, TryOnStrings.lookAtCamera),
      ],
    );
  }

  /// How far to slide a photo so that the tools do not cover the face in it.
  double _clearOfRail(ui.Image photo, Size room) {
    final HeadPose? pose = _pose.value;
    if (pose == null) return 0;
    final double fit = math.min(
      room.width / photo.width,
      room.height / photo.height,
    );
    final double x = (room.width - photo.width * fit) / 2 + pose.eyes.dx * fit;
    final double half = 85 * pose.pxPerMm * fit;
    final double over = x + half - (room.width - ToolRail.width);
    // Never push the other side of the face off the screen instead.
    return -math.min(math.max(0.0, over), math.max(0.0, x - half));
  }

  Widget _photoStage(TryOnAsset asset) {
    final ui.Image? photo = _photo;
    if (_detectingPhoto || photo == null) {
      return _detectingPhoto
          ? const _FaceGuide(caption: TryOnStrings.detecting)
          : _Notice(
              art: const _GlyphDisc(icon: PhosphorIconsLight.image),
              title: TryOnStrings.introTitle,
              body: TryOnStrings.noFaceInPhoto,
              primary: (TryOnStrings.pickPhoto, _pickPhoto),
            );
    }
    return Stack(
      fit: StackFit.expand,
      children: <Widget>[
        LayoutBuilder(
          builder: (BuildContext context, BoxConstraints room) =>
              Transform.translate(
                offset: Offset(_clearOfRail(photo, room.biggest), 0),
                child: FittedBox(
                  fit: BoxFit.contain,
                  child: SizedBox(
                    width: photo.width.toDouble(),
                    height: photo.height.toDouble(),
                    child: Stack(
                      fit: StackFit.expand,
                      children: <Widget>[
                        RawImage(image: photo, fit: BoxFit.fill),
                        _overlayLayer(asset),
                      ],
                    ),
                  ),
                ),
              ),
        ),
        _statusBanner(asset, TryOnStrings.noFaceInPhoto),
      ],
    );
  }

  Widget _statusBanner(TryOnAsset asset, String noFaceText) {
    return Positioned(
      left: AppSpacing.xl + AppSpacing.md,
      right: AppSpacing.xl + AppSpacing.md,
      // Clear of the top bar.
      top: MediaQuery.paddingOf(context).top + 64,
      child: ValueListenableBuilder<bool?>(
        valueListenable: _faceFound,
        builder: (BuildContext context, bool? found, _) {
          final String? text = _overlayFailed.contains(asset.slug)
              ? TryOnStrings.overlayFailed
              : found == false
              ? noFaceText
              : null;
          return AnimatedSwitcher(
            duration: MediaQuery.disableAnimationsOf(context)
                ? Duration.zero
                : AppMotion.medium,
            child: text == null
                ? const SizedBox.shrink()
                : Center(
                    key: ValueKey<String>(text),
                    child: _Glass(
                      padding: const EdgeInsets.symmetric(
                        horizontal: AppSpacing.md,
                        vertical: AppSpacing.sm,
                      ),
                      child: Text(
                        text,
                        textAlign: TextAlign.center,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: AppColors.lightBackground,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ),
          );
        },
      ),
    );
  }
}

class _FramePainter extends CustomPainter {
  _FramePainter({
    required this.parts,
    required this.asset,
    required this.scale,
    required this.drop,
    required this.pose,
  }) : super(repaint: pose);

  final FrameParts? parts;
  final TryOnAsset asset;
  final double scale;
  final double drop;
  final ValueListenable<HeadPose?> pose;

  @override
  void paint(Canvas canvas, Size size) {
    final FrameParts? f = parts;
    final HeadPose? p = pose.value;
    if (f == null || p == null) return;
    canvas.clipRect(Offset.zero & size);
    paintTryOn(canvas, f, asset, p, scale: scale, drop: drop);
  }

  @override
  bool shouldRepaint(_FramePainter old) =>
      old.parts != parts ||
      old.asset != asset ||
      old.scale != scale ||
      old.drop != drop;
}

// ─── Chrome ──────────────────────────────────────────────────────────────────

/// A translucent dark surface for controls floating over the camera.
class _Glass extends StatelessWidget {
  const _Glass({required this.child, this.padding, this.shape});

  final Widget child;
  final EdgeInsetsGeometry? padding;
  final BoxShape? shape;

  @override
  Widget build(BuildContext context) => Container(
    padding: padding,
    decoration: BoxDecoration(
      color: AppColors.darkBackground.withValues(alpha: 0.62),
      shape: shape ?? BoxShape.rectangle,
      borderRadius: shape == BoxShape.circle
          ? null
          : BorderRadius.circular(AppRadius.pill),
      border: Border.all(
        color: AppColors.lightBackground.withValues(alpha: 0.14),
      ),
    ),
    child: child,
  );
}

class _GlassIconButton extends StatelessWidget {
  const _GlassIconButton({
    required this.tooltip,
    required this.onPressed,
    required this.child,
  });

  final String tooltip;
  final VoidCallback onPressed;
  final Widget child;

  @override
  Widget build(BuildContext context) => Tooltip(
    message: tooltip,
    child: Semantics(
      button: true,
      label: tooltip,
      excludeSemantics: true,
      onTap: onPressed,
      child: PressScale(
        child: GestureDetector(
          onTap: onPressed,
          behavior: HitTestBehavior.opaque,
          child: SizedBox.square(
            dimension: AppSpacing.minTapTarget,
            child: _Glass(
              shape: BoxShape.circle,
              child: Center(
                child: IconTheme.merge(
                  data: const IconThemeData(
                    color: AppColors.lightBackground,
                    size: 22,
                  ),
                  child: child,
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

class _TopScrim extends StatelessWidget {
  const _TopScrim();

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: BoxDecoration(
      gradient: LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: <Color>[
          AppColors.darkBackground.withValues(alpha: 0.55),
          AppColors.darkBackground.withValues(alpha: 0),
        ],
      ),
    ),
  );
}

/// Back, the title, the camera/photo switch and the bag.
///
/// The Eyeglasses / Sunglasses segment belongs in the middle, but the try-on
/// manifest carries no category and every frame in it today is an eyeglass
/// frame, so there is nothing to switch between and the title sits there
/// instead.
class _TopBar extends ConsumerWidget {
  const _TopBar({required this.onBack, required this.modeSwitch});

  final VoidCallback onBack;

  /// (photo mode now?, switch) — null while there is nothing to switch.
  final (bool, VoidCallback)? modeSwitch;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final int bag = ref.watch(cartItemCountProvider);
    final (bool, VoidCallback)? mode = modeSwitch;
    return Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm,
        vertical: AppSpacing.xs,
      ),
      child: Row(
        children: <Widget>[
          _GlassIconButton(
            tooltip: TryOnStrings.back,
            onPressed: onBack,
            child: const Icon(AppIcons.back),
          ),
          Expanded(
            child: Text(
              TryOnStrings.title,
              textAlign: TextAlign.center,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                color: AppColors.lightBackground,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          if (mode != null) ...<Widget>[
            _GlassIconButton(
              tooltip: mode.$1
                  ? TryOnStrings.switchToCamera
                  : TryOnStrings.switchToPhoto,
              onPressed: mode.$2,
              child: Icon(mode.$1 ? AppIcons.camera : PhosphorIconsLight.image),
            ),
            const SizedBox(width: AppSpacing.sm),
          ],
          _GlassIconButton(
            tooltip: bag == 0
                ? TryOnStrings.bag
                : '${TryOnStrings.bag}, $bag ${bag == 1 ? 'item' : 'items'}',
            onPressed: () => context.push(Routes.cart),
            child: CountBadge(count: bag, child: const Icon(AppIcons.bag)),
          ),
        ],
      ),
    );
  }
}

/// A white card in the middle of the dark screen, for error and empty states
/// written for light surfaces.
class _LightPanel extends StatelessWidget {
  const _LightPanel({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => SafeArea(
    child: Center(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.md,
          64,
          AppSpacing.md,
          AppSpacing.md,
        ),
        child: Container(
          constraints: const BoxConstraints(maxWidth: 420),
          padding: const EdgeInsets.symmetric(vertical: AppSpacing.lg),
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.surface,
            borderRadius: BorderRadius.circular(AppRadius.xl),
          ),
          child: child,
        ),
      ),
    ),
  );
}

/// A face-shaped dotted oval, drawn in code. The guide for where to put
/// your face, and the art on the loading and intro states.
class _DottedOval extends StatelessWidget {
  const _DottedOval({required this.size, this.child});

  final Size size;
  final Widget? child;

  @override
  Widget build(BuildContext context) => SizedBox.fromSize(
    size: size,
    child: CustomPaint(
      painter: const _DottedOvalPainter(color: AppColors.lightBackground),
      child: child == null ? null : Center(child: child),
    ),
  );
}

class _DottedOvalPainter extends CustomPainter {
  const _DottedOvalPainter({required this.color});

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final Paint dot = Paint()..color = color.withValues(alpha: 0.75);
    final double rx = size.width / 2 - 3;
    final double ry = size.height / 2 - 3;
    final Offset c = size.center(Offset.zero);
    // Dots spaced evenly by angle; an ellipse this close to a circle keeps the
    // spacing visually even.
    const int dots = 64;
    for (int i = 0; i < dots; i++) {
      final double t = i / dots * 2 * math.pi;
      canvas.drawCircle(c + Offset(rx * math.cos(t), ry * math.sin(t)), 2, dot);
    }
  }

  @override
  bool shouldRepaint(_DottedOvalPainter old) => old.color != color;
}

/// The loading state: the face guide, a caption and a slim progress bar that
/// glides back and forth. Holds still with reduced motion.
class _FaceGuide extends StatefulWidget {
  const _FaceGuide({required this.caption});

  final String caption;

  @override
  State<_FaceGuide> createState() => _FaceGuideState();
}

class _FaceGuideState extends State<_FaceGuide>
    with SingleTickerProviderStateMixin {
  late final AnimationController _glide = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1400),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _glide
        ..stop()
        ..value = 0.5;
    } else if (!_glide.isAnimating) {
      _glide.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _glide.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    const Color on = AppColors.lightBackground;
    return Semantics(
      label: widget.caption,
      liveRegion: true,
      excludeSemantics: true,
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            const _DottedOval(
              size: Size(180, 236),
              child: Icon(PhosphorIconsLight.smiley, size: 56, color: on),
            ),
            const SizedBox(height: AppSpacing.lg),
            Text(
              widget.caption,
              style: Theme.of(context).textTheme.bodyMedium
                  ?.copyWith(color: on, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: AppSpacing.md),
            ClipRRect(
              borderRadius: BorderRadius.circular(AppRadius.pill),
              child: SizedBox(
                width: 160,
                height: 4,
                child: AnimatedBuilder(
                  animation: _glide,
                  builder: (BuildContext context, _) => Stack(
                    children: <Widget>[
                      Positioned.fill(
                        child: ColoredBox(color: on.withValues(alpha: 0.18)),
                      ),
                      Positioned(
                        left: Curves.easeInOut.transform(_glide.value) * 104,
                        top: 0,
                        bottom: 0,
                        width: 56,
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            color: on,
                            borderRadius: BorderRadius.circular(AppRadius.pill),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A glyph in a soft disc, for the camera-problem notices.
class _GlyphDisc extends StatelessWidget {
  const _GlyphDisc({required this.icon});

  final IconData icon;

  @override
  Widget build(BuildContext context) => Container(
    width: 88,
    height: 88,
    decoration: BoxDecoration(
      shape: BoxShape.circle,
      color: AppColors.lightBackground.withValues(alpha: 0.1),
    ),
    child: Icon(icon, size: 40, color: AppColors.lightBackground),
  );
}

/// Intro / problem panel: art, heading, text and up to three actions.
class _Notice extends StatelessWidget {
  const _Notice({
    required this.art,
    required this.title,
    required this.body,
    required this.primary,
    this.secondary,
    this.tertiary,
  });

  final Widget art;
  final String title;
  final String body;
  final (String, VoidCallback) primary;
  final (String, VoidCallback)? secondary;
  final (String, VoidCallback)? tertiary;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    const Color on = AppColors.lightBackground;
    // The words scroll when a small phone or a large text size runs out of
    // room; the buttons stay put, so the way forward is always on screen.
    return SafeArea(
      child: Padding(
        // Clear of the floating top bar (a 48 pt button plus its margin).
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.lg,
          60,
          AppSpacing.lg,
          AppSpacing.md,
        ),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Flexible(
                  child: SingleChildScrollView(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        // At large text the words need the picture's room.
                        if (textGrowth(context) < 1.3) ...<Widget>[
                          FadeSlideIn(child: Center(child: art)),
                          const SizedBox(height: AppSpacing.lg),
                        ],
                        FadeSlideIn(
                          index: 1,
                          child: Text(
                            title,
                            textAlign: TextAlign.center,
                            style: theme.textTheme.titleLarge?.copyWith(
                              color: on,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        FadeSlideIn(
                          index: 2,
                          child: Text(
                            body,
                            textAlign: TextAlign.center,
                            style: theme.textTheme.bodyMedium?.copyWith(
                              color: AppColors.darkMuted,
                              height: 1.5,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: AppSpacing.lg),
                FilledButton(onPressed: primary.$2, child: Text(primary.$1)),
                if (secondary != null) ...<Widget>[
                  const SizedBox(height: AppSpacing.sm),
                  OutlinedButton(
                    onPressed: secondary!.$2,
                    style: OutlinedButton.styleFrom(
                      foregroundColor: on,
                      side: BorderSide(color: on.withValues(alpha: 0.4)),
                    ),
                    child: Text(secondary!.$1),
                  ),
                ],
                if (tertiary != null) ...<Widget>[
                  const SizedBox(height: AppSpacing.xs),
                  TextButton(
                    onPressed: tertiary!.$2,
                    style: TextButton.styleFrom(foregroundColor: on),
                    child: Text(tertiary!.$1),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// The panel under the stage: the frame carousel, the chosen frame's name
/// and price, share, and the two ways on to the product page.
class _FramePanel extends ConsumerWidget {
  const _FramePanel({
    required this.sideways,
    required this.live,
    required this.assets,
    required this.bundled,
    required this.fits,
    required this.heading,
    required this.onShowAll,
    required this.asset,
    required this.onSelect,
  });

  /// Beside the picture, on a phone held sideways, instead of under it.
  final bool sideways;

  /// Over the live picture: see-through, and short.
  final bool live;
  final List<TryOnAsset> assets;
  final Set<String> bundled;
  final Map<String, FrameFit>? fits;

  /// What the strip is narrowed to, or null for every frame.
  final String? heading;
  final VoidCallback onShowAll;
  final TryOnAsset asset;
  final ValueChanged<String> onSelect;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    const Color on = AppColors.lightBackground;
    final AsyncValue<Product> product = ref.watch(
      productBySlugProvider(asset.slug),
    );
    final bool still = MediaQuery.disableAnimationsOf(context);

    final Widget details = switch (product) {
      AsyncData<Product>(:final Product value) => Column(
        key: ValueKey<String>('p-${value.slug}'),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            value.name,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: theme.textTheme.titleMedium?.copyWith(
              color: on,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            formatKes(value.priceKes),
            style: theme.textTheme.bodyMedium?.copyWith(
              color: AppColors.darkMuted,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
      AsyncError<Product>() => Text(
        TryOnStrings.productUnavailable,
        key: const ValueKey<String>('p-error'),
        style: theme.textTheme.bodyMedium?.copyWith(color: AppColors.darkMuted),
      ),
      _ => Theme(
        key: const ValueKey<String>('p-loading'),
        // Shimmer reads its colours from the scheme; give it dark ones here.
        data: theme.copyWith(
          colorScheme: theme.colorScheme.copyWith(
            surfaceContainerHighest: AppColors.darkBorder,
            surface: AppColors.darkMuted,
          ),
        ),
        child: const Shimmer(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              ShimmerBox(width: 160, height: 16),
              SizedBox(height: AppSpacing.xs + 2),
              ShimmerBox(width: 80, height: 14),
            ],
          ),
        ),
      ),
    };

    final Widget content = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (heading != null)
          Padding(
            padding: const EdgeInsets.only(left: AppSpacing.md),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    heading!,
                    style: theme.textTheme.titleSmall?.copyWith(
                      color: on,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                IconButton(
                  tooltip: TryOnStrings.showAll,
                  color: on,
                  icon: const Icon(AppIcons.close, size: 20),
                  onPressed: onShowAll,
                ),
              ],
            ),
          ),
        FrameCarousel(
          assets: assets,
          bundled: bundled,
          fits: fits,
          selected: asset.slug,
          onSelected: onSelect,
        ),
        const SizedBox(height: AppSpacing.md),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
          child: Row(
            children: <Widget>[
              Expanded(
                // A floor, not a fixed height, so a large text size
                // grows the row instead of clipping the price.
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: 44),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: AnimatedSwitcher(
                      duration: still ? Duration.zero : AppMotion.medium,
                      layoutBuilder: (Widget? current, List<Widget> previous) =>
                          Stack(
                            alignment: Alignment.centerLeft,
                            children: <Widget>[...previous, ?current],
                          ),
                      child: details,
                    ),
                  ),
                ),
              ),
              if (live) ...<Widget>[
                const SizedBox(width: AppSpacing.sm),
                FilledButton(
                  onPressed: () =>
                      openRoute(context, Routes.productOf(asset.slug)),
                  child: const Text(TryOnStrings.viewProduct),
                ),
              ],
            ],
          ),
        ),
        if (!live) const SizedBox(height: AppSpacing.md),
        if (!live)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: OutlinedButton(
                    onPressed: () =>
                        openRoute(context, Routes.productOf(asset.slug)),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: on,
                      side: BorderSide(color: on.withValues(alpha: 0.4)),
                    ),
                    child: const Text(TryOnStrings.seeDetails),
                  ),
                ),
                const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
                Expanded(
                  child: FilledButton(
                    onPressed: product.hasError
                        ? null
                        : () =>
                              openRoute(context, Routes.productOf(asset.slug)),
                    child: const FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Text(TryOnStrings.chooseFrame),
                    ),
                  ),
                ),
              ],
            ),
          ),
        if (!live)
          const SizedBox(height: AppSpacing.md)
        else
          Padding(
            padding: const EdgeInsets.fromLTRB(
              AppSpacing.md,
              AppSpacing.sm,
              AppSpacing.md,
              AppSpacing.sm,
            ),
            child: Text(
              TryOnStrings.liveNote,
              style: theme.textTheme.labelSmall?.copyWith(
                color: on,
                height: 1.4,
              ),
            ),
          ),
      ],
    );

    const Radius corner = Radius.circular(AppRadius.xl);
    const BorderSide edge = BorderSide(color: AppColors.darkBorder);
    final Widget panel = DecoratedBox(
      decoration: live && !sideways
          ? BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: <Color>[
                  AppColors.darkBackground.withValues(alpha: 0),
                  AppColors.darkBackground.withValues(alpha: 0.82),
                ],
                stops: const <double>[0, 0.55],
              ),
            )
          : BoxDecoration(
              color: AppColors.darkSurface,
              borderRadius: sideways
                  ? const BorderRadius.horizontal(left: corner)
                  : const BorderRadius.vertical(top: corner),
              border: sideways
                  ? const Border(left: edge)
                  : const Border(top: edge),
            ),
      child: SafeArea(
        top: sideways,
        left: !sideways,
        child: Padding(
          padding: const EdgeInsets.only(top: AppSpacing.md),
          child: sideways
              ? Center(child: SingleChildScrollView(child: content))
              : content,
        ),
      ),
    );
    if (!sideways) return panel;
    final double width = MediaQuery.sizeOf(context).width;
    return SizedBox(
      width: math.min(360, width * 0.45) + MediaQuery.paddingOf(context).right,
      height: double.infinity,
      child: panel,
    );
  }
}
