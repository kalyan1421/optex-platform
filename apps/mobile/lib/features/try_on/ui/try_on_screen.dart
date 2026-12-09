import 'dart:async';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_mlkit_face_detection/google_mlkit_face_detection.dart'
    show InputImage;
import 'package:image_picker/image_picker.dart';
import 'package:share_plus/share_plus.dart';

import '../../../core/models/money.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../catalog/domain/product.dart';
import '../../catalog/state/catalog_providers.dart';
import '../../catalog/ui/widgets/add_to_cart_button.dart';
import '../data/face_tracker.dart';
import '../data/frame_renderer.dart';
import '../domain/frame_placement.dart';
import '../domain/try_on_asset.dart';
import '../state/try_on_providers.dart';
import '../try_on_strings.dart';
import 'widgets/frame_carousel.dart';
import '../../support/fallback_back.dart';
import '../../../core/router/routes.dart';

enum _Phase { intro, starting, camera, cameraDenied, cameraUnavailable, photo }

/// Live camera frames are analysed at most this often. Detection is the
/// expensive part; ~12 per second plus smoothing reads as live.
const Duration _minFrameGap = Duration(milliseconds: 80);

/// How long without a face before the frame is hidden (web: 12 video frames).
const Duration _faceLostAfter = Duration(milliseconds: 400);

/// `/try-on?product=<slug>` — virtual try-on.
///
/// Front camera + on-device ML Kit face detection places a transparent frame
/// overlay from the two eye centres, with the storefront's span rule and
/// smoothing (see `domain/frame_placement.dart`). A privacy note is shown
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
  double _scale = 1;

  final Map<String, ui.Image> _overlays = <String, ui.Image>{};
  final Set<String> _overlayFailed = <String>{};
  final Set<String> _overlayLoading = <String>{};

  // Camera
  CameraController? _controller;
  CameraDescription? _camera;
  FaceTracker? _tracker;
  bool _processing = false;
  DateTime _lastFrame = DateTime.fromMillisecondsSinceEpoch(0);
  DateTime _lastFace = DateTime.fromMillisecondsSinceEpoch(0);
  bool _resumeCameraOnForeground = false;

  /// Pose in the stage's canvas space (camera preview or photo pixels).
  final ValueNotifier<FramePose?> _pose = ValueNotifier<FramePose?>(null);
  final ValueNotifier<bool?> _faceFound = ValueNotifier<bool?>(null);

  // Photo fallback
  ui.Image? _photo;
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
    for (final ui.Image img in _overlays.values) {
      img.dispose();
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
      if (mounted && _phase == _Phase.camera) _startCamera();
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
    if (_overlays.containsKey(slug) || _overlayLoading.contains(slug)) return;
    _overlayLoading.add(slug);
    _overlayFailed.remove(slug);
    try {
      final ui.Image img = await loadOverlayImage(asset);
      if (!mounted) {
        img.dispose();
        return;
      }
      setState(() => _overlays[slug] = img);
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
        _pose.value = smoothPose(
          _pose.value,
          poseFromEyes(
            map(eyes.eyeA),
            map(eyes.eyeB),
            yawDegrees: eyes.yawDegrees,
          ),
        );
        _lastFace = DateTime.now();
        _faceFound.value = true;
      } else if (DateTime.now().difference(_lastFace) > _faceLostAfter) {
        _pose.value = null;
        _faceFound.value = false;
      }
    } catch (e) {
      debugPrint('[try-on] detection error: $e');
    } finally {
      _processing = false;
    }
  }

  /// The preview in portrait: the plugin reports `previewSize` landscape.
  Size? _previewCanvasSize(CameraController c) {
    final Size? s = c.value.previewSize;
    if (s == null) return null;
    return s.width > s.height ? Size(s.height, s.width) : s;
  }

  // ── Photo fallback ───────────────────────────────────────────────────────

  Future<void> _pickPhoto() async {
    final XFile? file = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      maxWidth: kSnapshotMaxEdge,
      maxHeight: kSnapshotMaxEdge,
      imageQuality: 92,
    );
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
      _pose.value = eyes == null
          ? null
          : poseFromEyes(eyes.eyeA, eyes.eyeB, yawDegrees: eyes.yawDegrees);
      _faceFound.value = eyes != null;
    } catch (e) {
      debugPrint('[try-on] photo detection error: $e');
      _faceFound.value = false;
    } finally {
      if (mounted) setState(() => _detectingPhoto = false);
    }
  }

  // ── Share ────────────────────────────────────────────────────────────────

  Future<void> _share(TryOnAsset asset, Rect? origin) async {
    final ui.Image? overlay = _overlays[asset.slug];
    if (_sharing || overlay == null) return;
    setState(() => _sharing = true);
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    String? path;
    try {
      path = _phase == _Phase.photo
          ? await _composePhoto(asset, overlay)
          : await _composeCameraShot(asset, overlay);
      if (path == null) {
        messenger.showSnackBar(
          const SnackBar(content: Text(TryOnStrings.snapshotFailed)),
        );
        return;
      }
      await SharePlus.instance.share(
        ShareParams(
          files: <XFile>[XFile(path, mimeType: 'image/png')],
          text: TryOnStrings.shareText,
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

  Future<String?> _composePhoto(TryOnAsset asset, ui.Image overlay) async {
    final ui.Image? photo = _photo;
    final FramePose? pose = _pose.value;
    if (photo == null || pose == null) return null;
    return composeSnapshot(
      base: photo,
      overlay: overlay,
      asset: asset,
      pose: pose,
      scale: _scale,
    );
  }

  /// Takes a still, finds the face in it again (the still's resolution and
  /// orientation differ from the stream's) and composes the frame onto it.
  /// The saved picture is the un-mirrored view, as phone camera apps save it.
  Future<String?> _composeCameraShot(TryOnAsset asset, ui.Image overlay) async {
    final CameraController? c = _controller;
    if (c == null || !c.value.isInitialized) return null;
    if (c.value.isStreamingImages) await c.stopImageStream();
    XFile? shot;
    try {
      shot = await c.takePicture();
      final EyeObservation? eyes = await _faceTracker.processFile(shot.path);
      if (eyes == null) return null;
      final ui.Image base = await decodeImageFile(shot.path);
      try {
        return await composeSnapshot(
          base: base,
          overlay: overlay,
          asset: asset,
          pose: poseFromEyes(eyes.eyeA, eyes.eyeB, yawDegrees: eyes.yawDegrees),
          scale: _scale,
        );
      } finally {
        base.dispose();
      }
    } finally {
      if (shot != null) {
        unawaited(File(shot.path).delete().catchError((Object _) => File('')));
      }
      if (mounted && _controller == c && !c.value.isStreamingImages) {
        await c.startImageStream(_onFrame);
      }
    }
  }

  // ── Build ────────────────────────────────────────────────────────────────

  @override
  Widget build(BuildContext context) {
    final AsyncValue<TryOnManifest> manifest = ref.watch(tryOnManifestProvider);
    return Scaffold(
      backgroundColor: AppColors.brandDark,
      appBar: AppBar(
        leading: fallbackBack(context, Routes.shop),
        title: const Text(TryOnStrings.title),
        backgroundColor: AppColors.brandDark,
        foregroundColor: Colors.white,
      ),
      body: manifest.when(
        loading: () => const AppLoading(),
        error: (Object e, StackTrace _) => AppErrorView(
          error: e,
          onRetry: () => ref.invalidate(tryOnManifestProvider),
        ),
        data: (TryOnManifest m) {
          if (m.isEmpty) {
            return const AppEmptyState(
              title: TryOnStrings.title,
              message: TryOnStrings.overlayFailed,
              icon: Icons.visibility_off_outlined,
            );
          }
          _ensureSlug(m);
          final TryOnAsset asset = m[_slug]!;
          _loadOverlay(asset);
          return Column(
            children: <Widget>[
              Expanded(child: _stage(asset)),
              _Controls(
                manifest: m,
                asset: asset,
                scale: _scale,
                sharing: _sharing,
                canShare:
                    _overlays.containsKey(asset.slug) &&
                    (_phase == _Phase.camera ||
                        (_phase == _Phase.photo && _pose.value != null)),
                photoMode: _phase == _Phase.photo,
                showModeSwitch:
                    _phase == _Phase.camera || _phase == _Phase.photo,
                onSelect: (String slug) => setState(() => _slug = slug),
                onScale: (double v) => setState(() => _scale = v),
                onShare: (Rect? origin) => _share(asset, origin),
                onUseCamera: _startCamera,
                onUsePhoto: _pickPhoto,
              ),
            ],
          );
        },
      ),
    );
  }

  Widget _stage(TryOnAsset asset) {
    return switch (_phase) {
      _Phase.intro => _Notice(
        icon: Icons.face_retouching_natural_outlined,
        title: TryOnStrings.introTitle,
        body: TryOnStrings.introBody,
        primary: (TryOnStrings.useCamera, _startCamera),
        secondary: (TryOnStrings.usePhoto, _pickPhoto),
      ),
      _Phase.starting => const Center(
        child: CircularProgressIndicator(color: Colors.white),
      ),
      _Phase.cameraDenied => _Notice(
        icon: Icons.no_photography_outlined,
        title: TryOnStrings.cameraDeniedTitle,
        body: TryOnStrings.cameraDeniedBody,
        primary: (TryOnStrings.pickPhoto, _pickPhoto),
        secondary: (TryOnStrings.tryCameraAgain, _startCamera),
      ),
      _Phase.cameraUnavailable => _Notice(
        icon: Icons.no_photography_outlined,
        title: TryOnStrings.cameraUnavailableTitle,
        body: TryOnStrings.cameraUnavailableBody,
        primary: (TryOnStrings.pickPhoto, _pickPhoto),
      ),
      _Phase.camera => _cameraStage(asset),
      _Phase.photo => _photoStage(asset),
    };
  }

  Widget _overlayLayer(TryOnAsset asset) => CustomPaint(
    painter: _FramePainter(
      overlay: _overlays[asset.slug],
      asset: asset,
      scale: _scale,
      pose: _pose,
    ),
  );

  Widget _cameraStage(TryOnAsset asset) {
    final CameraController? c = _controller;
    if (c == null || !c.value.isInitialized) {
      return const Center(
        child: CircularProgressIndicator(color: Colors.white),
      );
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
        _statusBanner(asset, TryOnStrings.lookAtCamera),
      ],
    );
  }

  Widget _photoStage(TryOnAsset asset) {
    final ui.Image? photo = _photo;
    if (_detectingPhoto || photo == null) {
      return _detectingPhoto
          ? const Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  CircularProgressIndicator(color: Colors.white),
                  SizedBox(height: AppSpacing.md),
                  Text(
                    TryOnStrings.detecting,
                    style: TextStyle(color: Colors.white),
                  ),
                ],
              ),
            )
          : _Notice(
              icon: Icons.photo_outlined,
              title: TryOnStrings.introTitle,
              body: TryOnStrings.noFaceInPhoto,
              primary: (TryOnStrings.pickPhoto, _pickPhoto),
            );
    }
    return Stack(
      fit: StackFit.expand,
      children: <Widget>[
        FittedBox(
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
        _statusBanner(asset, TryOnStrings.noFaceInPhoto),
      ],
    );
  }

  Widget _statusBanner(TryOnAsset asset, String noFaceText) {
    return Positioned(
      left: AppSpacing.md,
      right: AppSpacing.md,
      top: AppSpacing.md,
      child: ValueListenableBuilder<bool?>(
        valueListenable: _faceFound,
        builder: (BuildContext context, bool? found, _) {
          final String? text = _overlayFailed.contains(asset.slug)
              ? TryOnStrings.overlayFailed
              : found == false
              ? noFaceText
              : null;
          if (text == null) return const SizedBox.shrink();
          return Center(
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: AppColors.brandDark.withValues(alpha: 0.8),
                borderRadius: BorderRadius.circular(AppSpacing.md),
              ),
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.md,
                  vertical: AppSpacing.sm,
                ),
                child: Text(
                  text,
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Colors.white),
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
    required this.overlay,
    required this.asset,
    required this.scale,
    required this.pose,
  }) : super(repaint: pose);

  final ui.Image? overlay;
  final TryOnAsset asset;
  final double scale;
  final ValueListenable<FramePose?> pose;

  @override
  void paint(Canvas canvas, Size size) {
    final ui.Image? img = overlay;
    final FramePose? p = pose.value;
    if (img == null || p == null) return;
    paintFrame(canvas, img, asset, p, scale: scale);
  }

  @override
  bool shouldRepaint(_FramePainter old) =>
      old.overlay != overlay || old.asset != asset || old.scale != scale;
}

/// Intro / problem panel: icon, heading, text and up to two actions.
class _Notice extends StatelessWidget {
  const _Notice({
    required this.icon,
    required this.title,
    required this.body,
    required this.primary,
    this.secondary,
  });

  final IconData icon;
  final String title;
  final String body;
  final (String, VoidCallback) primary;
  final (String, VoidCallback)? secondary;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Icon(icon, size: AppSpacing.xxl, color: Colors.white),
            const SizedBox(height: AppSpacing.md),
            Text(
              title,
              textAlign: TextAlign.center,
              style: theme.textTheme.titleLarge?.copyWith(
                color: Colors.white,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: AppSpacing.sm),
            Text(
              body,
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: Colors.white.withValues(alpha: 0.8),
                height: 1.5,
              ),
            ),
            const SizedBox(height: AppSpacing.lg),
            FilledButton(onPressed: primary.$2, child: Text(primary.$1)),
            if (secondary != null) ...<Widget>[
              const SizedBox(height: AppSpacing.sm),
              TextButton(
                onPressed: secondary!.$2,
                style: TextButton.styleFrom(foregroundColor: Colors.white),
                child: Text(secondary!.$1),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Bottom sheet-style panel: carousel, size slider, product + actions.
class _Controls extends ConsumerWidget {
  const _Controls({
    required this.manifest,
    required this.asset,
    required this.scale,
    required this.sharing,
    required this.canShare,
    required this.photoMode,
    required this.showModeSwitch,
    required this.onSelect,
    required this.onScale,
    required this.onShare,
    required this.onUseCamera,
    required this.onUsePhoto,
  });

  final TryOnManifest manifest;
  final TryOnAsset asset;
  final double scale;
  final bool sharing;
  final bool canShare;
  final bool photoMode;
  final bool showModeSwitch;
  final ValueChanged<String> onSelect;
  final ValueChanged<double> onScale;
  final void Function(Rect? origin) onShare;
  final VoidCallback onUseCamera;
  final VoidCallback onUsePhoto;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final AsyncValue<Product> product = ref.watch(
      productBySlugProvider(asset.slug),
    );
    return Material(
      color: theme.scaffoldBackgroundColor,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.only(top: AppSpacing.md),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              FrameCarousel(
                assets: manifest.assets.values.toList(growable: false),
                selected: asset.slug,
                onSelected: onSelect,
              ),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
                child: Row(
                  children: <Widget>[
                    Text(TryOnStrings.size, style: theme.textTheme.labelLarge),
                    Expanded(
                      child: Slider(
                        value: scale,
                        min: kMinFrameScale,
                        max: kMaxFrameScale,
                        label: '${(scale * 100).round()}%',
                        semanticFormatterCallback: (double v) =>
                            '${(v * 100).round()} percent',
                        onChanged: onScale,
                      ),
                    ),
                    if (showModeSwitch)
                      TextButton(
                        onPressed: photoMode ? onUseCamera : onUsePhoto,
                        child: Text(
                          photoMode
                              ? TryOnStrings.switchToCamera
                              : TryOnStrings.switchToPhoto,
                        ),
                      ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.md,
                  0,
                  AppSpacing.md,
                  AppSpacing.sm,
                ),
                child: product.when(
                  loading: () => const LinearProgressIndicator(),
                  error: (Object _, StackTrace _) => Text(
                    TryOnStrings.productUnavailable,
                    style: theme.textTheme.bodyMedium,
                  ),
                  data: (Product p) => Text(
                    '${p.name} · ${formatKes(p.priceKes)}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
                child: Row(
                  children: <Widget>[
                    Builder(
                      builder: (BuildContext ctx) => OutlinedButton.icon(
                        onPressed: canShare && !sharing
                            ? () {
                                final RenderBox? box =
                                    ctx.findRenderObject() as RenderBox?;
                                onShare(
                                  box == null
                                      ? null
                                      : box.localToGlobal(Offset.zero) &
                                            box.size,
                                );
                              }
                            : null,
                        icon: sharing
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                ),
                              )
                            : const Icon(Icons.ios_share_outlined),
                        label: const Text(TryOnStrings.share),
                      ),
                    ),
                    const SizedBox(width: AppSpacing.md),
                    Expanded(
                      child: switch (product) {
                        AsyncData<Product>(:final Product value) =>
                          AddToCartButton(product: value),
                        AsyncError<Product>() => const FilledButton(
                          onPressed: null,
                          child: Text(TryOnStrings.productUnavailable),
                        ),
                        _ => const FilledButton(
                          onPressed: null,
                          child: Text(TryOnStrings.addToCart),
                        ),
                      },
                    ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(AppSpacing.md),
                child: Text(
                  TryOnStrings.disclaimer,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.outline,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
