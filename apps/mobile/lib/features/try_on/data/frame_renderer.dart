import 'dart:async';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/painting.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';

import '../../../core/env/app_env.dart';
import '../domain/frame_model.dart';
import '../domain/frame_placement.dart';
import '../domain/head_pose.dart';
import '../domain/try_on_asset.dart';
import 'frame_3d_painter.dart';

/// Draws a frame on a head: in 3D when the app has its parts, else as the flat
/// overlay.
void paintTryOn(
  Canvas canvas,
  FrameParts parts,
  TryOnAsset asset,
  HeadPose pose, {
  double scale = 1,
  double drop = 0,
}) {
  if (parts.model == null) {
    paintFrame(canvas, parts.front, asset, pose.flat, scale: scale);
  } else {
    paintFrame3d(canvas, parts, pose, scale: scale, drop: drop);
  }
}

/// Draws one flat overlay onto [canvas] at [pose] (web: `drawFrame`).
void paintFrame(
  Canvas canvas,
  ui.Image overlay,
  TryOnAsset asset,
  FramePose pose, {
  double scale = 1,
}) {
  final Rect dst = overlayRect(asset, pose, scale: scale);
  final Paint paint = Paint()
    ..filterQuality = FilterQuality.medium
    ..isAntiAlias = true;
  final double iw = overlay.width.toDouble();
  final double ih = overlay.height.toDouble();
  final Rect src = asset.mode == TryOnMode.multiply
      ? Rect.fromLTWH(
          asset.crop.x * iw,
          asset.crop.y * ih,
          asset.crop.w * iw,
          asset.crop.h * ih,
        )
      : Rect.fromLTWH(0, 0, iw, ih);
  if (asset.mode == TryOnMode.multiply) paint.blendMode = BlendMode.multiply;
  canvas
    ..save()
    ..translate(pose.cx, pose.cy)
    ..rotate(pose.angle)
    ..drawImageRect(overlay, src, dst, paint)
    ..restore();
}

/// The clean front view of a frame that has 3D parts.
String frontAsset(String slug) => 'assets/branding/tryon_$slug.webp';

String _armAsset(String slug) => 'assets/branding/tryon_${slug}_arm.webp';

/// The pictures for one frame: bundled 3D parts when there are any, otherwise
/// the storefront's overlay.
Future<FrameParts> loadFrameParts(TryOnAsset asset, FrameModel? model) async {
  if (model == null) return FrameParts(front: await loadOverlayImage(asset));
  return FrameParts(
    front: await _bundled(frontAsset(asset.slug)),
    arm: model.hasArm ? await _bundled(_armAsset(asset.slug)) : null,
    model: model,
  );
}

Future<ui.Image> _bundled(String key) async {
  final ByteData data = await rootBundle.load(key);
  return _decode(
    data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes),
  );
}

/// The overlay's URL on the storefront.
String overlayUrl(TryOnAsset asset) =>
    AppEnv.mediaUrl(asset.src) ?? '${AppEnv.webBaseUrl}${asset.src}';

/// Decodes an overlay through `cached_network_image`'s disk cache, so a frame
/// is downloaded once and switching back to it is instant.
Future<ui.Image> loadOverlayImage(TryOnAsset asset) {
  final ImageProvider<Object> provider = CachedNetworkImageProvider(
    overlayUrl(asset),
  );
  final Completer<ui.Image> done = Completer<ui.Image>();
  final ImageStream stream = provider.resolve(ImageConfiguration.empty);
  late final ImageStreamListener listener;
  listener = ImageStreamListener(
    (ImageInfo info, bool _) {
      if (!done.isCompleted) done.complete(info.image.clone());
      info.dispose();
      stream.removeListener(listener);
    },
    onError: (Object error, StackTrace? stack) {
      if (!done.isCompleted) done.completeError(error, stack);
      stream.removeListener(listener);
    },
  );
  stream.addListener(listener);
  return done.future;
}

/// Decodes an image file, honouring its EXIF orientation.
Future<ui.Image> decodeImageFile(String path) async =>
    _decode(await File(path).readAsBytes());

Future<ui.Image> _decode(Uint8List bytes) async {
  final ui.Codec codec = await ui.instantiateImageCodec(bytes);
  final ui.FrameInfo frame = await codec.getNextFrame();
  codec.dispose();
  return frame.image;
}

/// Writes [image] as it is shown, with no orientation note, for ML Kit.
Future<File> writeUprightCopy(ui.Image image) async {
  final ByteData? data = await image.toByteData(format: ui.ImageByteFormat.png);
  if (data == null) throw StateError('Could not encode the picture');
  final Directory dir = await getTemporaryDirectory();
  return File(
    '${dir.path}/upright-${DateTime.now().microsecondsSinceEpoch}.png',
  ).writeAsBytes(data.buffer.asUint8List(), flush: true);
}

/// Longest edge of a shared snapshot.
const double kSnapshotMaxEdge = 1600;

/// Renders [base] with the frame on it and writes a PNG to the temp folder.
/// [pose] is in [base]'s pixel space. Returns the file path.
Future<String> composeSnapshot({
  required ui.Image base,
  required FrameParts parts,
  required TryOnAsset asset,
  required HeadPose pose,
  required double scale,
  double drop = 0,
}) async {
  final double bw = base.width.toDouble();
  final double bh = base.height.toDouble();
  final double longest = bw > bh ? bw : bh;
  final double k = longest > kSnapshotMaxEdge ? kSnapshotMaxEdge / longest : 1;
  final int outW = (bw * k).round();
  final int outH = (bh * k).round();

  final ui.PictureRecorder recorder = ui.PictureRecorder();
  final Canvas canvas = Canvas(recorder);
  canvas.scale(k);
  canvas.drawImage(
    base,
    Offset.zero,
    Paint()..filterQuality = FilterQuality.medium,
  );
  paintTryOn(canvas, parts, asset, pose, scale: scale, drop: drop);
  final ui.Picture picture = recorder.endRecording();
  final ui.Image image = await picture.toImage(outW, outH);
  picture.dispose();
  final ByteData? data = await image.toByteData(format: ui.ImageByteFormat.png);
  image.dispose();
  if (data == null) throw StateError('Could not encode the snapshot');

  final Directory dir = await getTemporaryDirectory();
  final File file = File(
    '${dir.path}/optex-try-on-${asset.slug}-${DateTime.now().millisecondsSinceEpoch}.png',
  );
  await file.writeAsBytes(data.buffer.asUint8List(), flush: true);
  return file.path;
}
