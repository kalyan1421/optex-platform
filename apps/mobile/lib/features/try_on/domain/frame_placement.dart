import 'dart:ui';

import 'try_on_asset.dart';

/// Placement math for the virtual try-on.
///
/// The head's own pose is in `head_pose.dart`. This file holds the flat overlay
/// for a frame without 3D parts, the size slider's range, and the step from
/// the camera's picture to the screen.

/// Frame width as a multiple of the outer-eye-corner span. Same value as the
/// web's `FRAME_TO_EYE_SPAN`: adult outer canthal distance is ~90 mm and a
/// frame front ~135-145 mm, and the overlays include the temple stubs.
const double kFrameToEyeSpan = 1.6;

/// Outer-eye-corner span as a multiple of the eye-centre span.
///
/// The web measures corner to corner; ML Kit's eye landmarks are the eye
/// centres. Adult outer canthal distance (~90 mm) over interpupillary
/// distance (~63 mm) is ~1.43, so this keeps the web's span rule intact.
const double kOuterSpanPerEyeCentreSpan = 1.43;

/// Size slider range, as on the web.
const double kMinFrameScale = 0.8;
const double kMaxFrameScale = 1.25;

/// Where to draw a frame: centre between the eyes, width in canvas pixels,
/// and roll in radians (clockwise positive, canvas y points down).
class FramePose {
  const FramePose({
    required this.cx,
    required this.cy,
    required this.width,
    required this.angle,
  });

  final double cx;
  final double cy;
  final double width;
  final double angle;

  @override
  String toString() =>
      'FramePose(cx: $cx, cy: $cy, width: $width, angle: $angle)';
}

/// The overlay's rectangle in the pose's local frame: origin at the pose
/// centre, x along the eye line after rotating by `pose.angle`.
///
/// The point [TryOnAsset.eyeLine] of the way down the overlay goes on the eye
/// line (web: `drawFrame`). [offset] is a nudge in units of the drawn width.
Rect overlayRect(
  TryOnAsset asset,
  FramePose pose, {
  double scale = 1,
  Offset offset = Offset.zero,
}) {
  final double w = pose.width * scale;
  final double h = w * asset.aspect;
  return Rect.fromLTWH(
    -w / 2 + offset.dx * w,
    -asset.eyeLine * h + offset.dy * w,
    w,
    h,
  );
}

/// Maps a point reported by ML Kit for a camera-stream frame onto the canvas
/// the preview is drawn in.
///
/// Follows the coordinate translator of the official `google_ml_kit_flutter`
/// example, which is what the plugin's coordinate spaces are tested against:
///
/// * Android delivers the analysis frame un-rotated, so ML Kit's points are in
///   the rotated (upright) space whose width is the frame's *height* for 90°
///   and 270°. The front camera's preview is mirrored on screen but its
///   analysis frames are not, hence the flip at 270° (front camera, portrait).
/// * iOS delivers frames already upright and mirrored for the front camera,
///   so points are in the frame's own space.
///
/// [imageSize] is the stream frame's size as delivered (`CameraImage.width`
/// x `height`); [rotationDegrees] is the rotation handed to ML Kit.
Offset mapImagePoint(
  Offset point, {
  required Size imageSize,
  required Size canvasSize,
  required int rotationDegrees,
  required bool isIOS,
  required bool frontCamera,
}) {
  final bool quarterTurn = rotationDegrees == 90 || rotationDegrees == 270;
  final double srcW = quarterTurn && !isIOS
      ? imageSize.height
      : imageSize.width;
  final double srcH = quarterTurn && !isIOS
      ? imageSize.width
      : imageSize.height;
  final double x = point.dx * canvasSize.width / srcW;
  final double y = point.dy * canvasSize.height / srcH;
  return Offset(
    isMirrored(rotationDegrees, frontCamera: frontCamera)
        ? canvasSize.width - x
        : x,
    y,
  );
}

/// Whether the screen shows the analysed picture the other way round, which
/// swaps the points and the direction the head turns.
bool isMirrored(int rotationDegrees, {required bool frontCamera}) =>
    switch (rotationDegrees) {
      90 => false,
      270 => true,
      _ => frontCamera,
    };
