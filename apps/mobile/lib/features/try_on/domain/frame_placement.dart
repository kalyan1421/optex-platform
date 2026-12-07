import 'dart:math' as math;
import 'dart:ui';

import 'try_on_asset.dart';

/// Placement math for the virtual try-on.
///
/// Ported from the storefront (`apps/web/components/try-on/face-tracking.js`)
/// so a frame sits the same way on the phone as on the web. The one real
/// difference is the input: MediaPipe gives the web 478 3D landmarks, ML Kit
/// gives the app one 2D point per eye plus the head's Euler angles. The
/// constants below convert one to the other; see [poseFromEyes].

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

/// Floor for the yaw correction. The web uses the 3D corner-to-corner span so
/// turning the head does not shrink the frame; ML Kit's points are 2D, so the
/// projected span is divided by cos(yaw) instead. Past ~60° the correction
/// would blow up on noise, so it is capped.
const double kMinYawCosine = 0.5;

/// Weight of a new sample in [smoothPose]. Same as the web.
const double kPoseSmoothing = 0.45;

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

  /// The same pose in a canvas [factor] times larger.
  FramePose scaled(double factor) => FramePose(
    cx: cx * factor,
    cy: cy * factor,
    width: width * factor,
    angle: angle,
  );

  @override
  String toString() =>
      'FramePose(cx: $cx, cy: $cy, width: $width, angle: $angle)';
}

/// Pose from the two eye centres, already in canvas coordinates (that is,
/// after any mirroring — see [mapImagePoint]).
///
/// [yawDegrees] is ML Kit's `headEulerAngleY`; pass 0 when unknown.
FramePose poseFromEyes(Offset eyeA, Offset eyeB, {double yawDegrees = 0}) {
  final double centreSpan = (eyeB - eyeA).distance;
  final double cosYaw = math
      .cos(yawDegrees * math.pi / 180)
      .abs()
      .clamp(kMinYawCosine, 1.0);
  final double outerSpan = centreSpan * kOuterSpanPerEyeCentreSpan / cosYaw;
  // Angle from the screen-left eye to the screen-right eye, whichever is
  // which anatomically, exactly as the web does.
  final (Offset a, Offset b) = eyeA.dx <= eyeB.dx ? (eyeA, eyeB) : (eyeB, eyeA);
  return FramePose(
    cx: (eyeA.dx + eyeB.dx) / 2,
    cy: (eyeA.dy + eyeB.dy) / 2,
    width: outerSpan * kFrameToEyeSpan,
    angle: math.atan2(b.dy - a.dy, b.dx - a.dx),
  );
}

/// Exponential moving average over poses (web: `smoothPose`). Takes the
/// jitter out of per-frame landmark noise without visible lag. The angle is
/// blended along the shorter way round.
FramePose smoothPose(
  FramePose? prev,
  FramePose next, {
  double k = kPoseSmoothing,
}) {
  if (prev == null) return next;
  double da = next.angle - prev.angle;
  while (da > math.pi) {
    da -= 2 * math.pi;
  }
  while (da < -math.pi) {
    da += 2 * math.pi;
  }
  return FramePose(
    cx: prev.cx + k * (next.cx - prev.cx),
    cy: prev.cy + k * (next.cy - prev.cy),
    width: prev.width + k * (next.width - prev.width),
    angle: prev.angle + k * da,
  );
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
  final bool mirror = switch (rotationDegrees) {
    90 => false,
    270 => true,
    _ => frontCamera,
  };
  return Offset(mirror ? canvasSize.width - x : x, y);
}
