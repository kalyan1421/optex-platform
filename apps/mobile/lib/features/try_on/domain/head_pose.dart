import 'dart:math' as math;
import 'dart:ui';

import 'frame_placement.dart';

/// Adult distance between the pupils, in millimetres. It turns the measured
/// pixels into a real scale, so a 143 mm frame is drawn wider than a 130 mm one.
const double kEyeDistanceMm = 63;

/// A usual face at its widest, which the head below is modelled on.
const double kUsualFaceWidthMm = 137;

/// Turns past these are held: the detector's own angles stop being reliable.
const double kMaxYaw = 55 * math.pi / 180;
const double kMaxPitch = 35 * math.pi / 180;

/// A phone's front lens: focal length as a share of the picture's long side.
const double kFocalPerLongSide = 0.7;

/// A point in millimetres on the head: x to the screen's right, y down, z
/// towards the viewer, from the point between the pupils.
class Point3 {
  const Point3(this.x, this.y, this.z);

  final double x;
  final double y;
  final double z;
}

/// Where a head is and which way it faces, enough to draw something in 3D on
/// it. Angles are radians in the canvas's own directions.
class HeadPose {
  const HeadPose({
    required this.eyes,
    required this.pxPerMm,
    required this.yaw,
    required this.pitch,
    required this.roll,
    required this.distanceMm,
    this.eyeDistanceMm = kEyeDistanceMm,
    this.headScale = 1,
  });

  /// Between the pupils, in canvas pixels.
  final Offset eyes;
  final double pxPerMm;

  /// Positive: turned towards the screen's right.
  final double yaw;

  /// Positive: looking up.
  final double pitch;

  /// Positive: clockwise on screen.
  final double roll;

  /// From the camera to the eyes; what gives the picture its perspective.
  final double distanceMm;

  /// The customer's own pupil distance, when they gave one.
  final double eyeDistanceMm;

  /// Width of this head next to a usual one.
  final double headScale;

  /// [eyeA], [eyeB] in canvas pixels, in either order.
  factory HeadPose.fromEyes(
    Offset eyeA,
    Offset eyeB, {
    required double yawDegrees,
    required double pitchDegrees,
    required double longSidePx,
    double eyeDistanceMm = kEyeDistanceMm,
    double headScale = 1,
  }) {
    final (Offset a, Offset b) = eyeA.dx <= eyeB.dx
        ? (eyeA, eyeB)
        : (eyeB, eyeA);
    final double yaw = (yawDegrees * math.pi / 180).clamp(-kMaxYaw, kMaxYaw);
    final double pitch = (pitchDegrees * math.pi / 180).clamp(
      -kMaxPitch,
      kMaxPitch,
    );
    // How long, and how tilted, the line between the eyes looks on a head
    // turned this way but not tilted sideways.
    final double lineX = math.cos(yaw);
    final double lineY = math.sin(yaw) * math.sin(pitch);
    final double pxPerMm =
        (b - a).distance /
        (eyeDistanceMm * math.sqrt(lineX * lineX + lineY * lineY));
    return HeadPose(
      eyes: (a + b) / 2,
      pxPerMm: pxPerMm,
      yaw: yaw,
      pitch: pitch,
      roll: math.atan2(b.dy - a.dy, b.dx - a.dx) - math.atan2(lineY, lineX),
      distanceMm: pxPerMm <= 0
          ? 400
          : (longSidePx * kFocalPerLongSide / pxPerMm).clamp(280.0, 1200.0),
      eyeDistanceMm: eyeDistanceMm,
      headScale: headScale,
    );
  }

  /// The same head for the flat overlay of a frame without 3D parts.
  FramePose get flat => FramePose(
    cx: eyes.dx,
    cy: eyes.dy,
    width:
        pxPerMm * eyeDistanceMm * kOuterSpanPerEyeCentreSpan * kFrameToEyeSpan,
    angle: roll,
  );

  Projector projector() => Projector._(this);
}

/// Puts points of the head on the canvas. Holds the sines and cosines, so
/// hundreds of points cost little.
class Projector {
  Projector._(this.pose)
    : _cy = math.cos(pose.yaw),
      _sy = math.sin(pose.yaw),
      _cp = math.cos(pose.pitch),
      _sp = math.sin(pose.pitch),
      _cr = math.cos(pose.roll),
      _sr = math.sin(pose.roll);

  final HeadPose pose;
  final double _cy, _sy, _cp, _sp, _cr, _sr;

  Offset project(double x, double y, double z) {
    final double x1 = x * _cy + z * _sy;
    final double z1 = -x * _sy + z * _cy;
    final double y2 = y * _cp - z1 * _sp;
    final double z2 = y * _sp + z1 * _cp;
    final double k =
        pose.pxPerMm * pose.distanceMm / math.max(50, pose.distanceMm - z2);
    return Offset(
      pose.eyes.dx + k * (x1 * _cr - y2 * _sr),
      pose.eyes.dy + k * (x1 * _sr + y2 * _cr),
    );
  }

  /// Where the camera is, seen from the head.
  Point3 get camera {
    final double d = pose.distanceMm;
    final double z1 = d * _cp;
    return Point3(-z1 * _sy, d * _sp, z1 * _cy);
  }
}

/// Half the width of a head at the ears and half its depth, and how square
/// its outline is from above. A face is flatter in front than an oval.
const double _headHalfWidth = 75;
const double _headHalfDepth = 95;
const double _headCentreZ = -88;
const double _headSquareness = 2.6;

bool _insideHead(double x, double z, double scale) =>
    math.pow((x / (_headHalfWidth * scale)).abs(), _headSquareness) +
        math.pow(((z - _headCentreZ) / _headHalfDepth).abs(), _headSquareness) <
    1;

/// Whether the head stands between the camera and a point beside it. This is
/// what hides the far arm, and the far end of the near one.
bool hiddenByHead(Point3 point, Point3 camera, {double headScale = 1}) {
  final double dx = camera.x - point.x;
  final double dz = camera.z - point.z;
  final double length = math.sqrt(dx * dx + dz * dz);
  if (length == 0) return false;
  for (double step = 4; step <= 200; step += 7) {
    if (_insideHead(
      point.x + dx / length * step,
      point.z + dz / length * step,
      headScale,
    )) {
      return true;
    }
  }
  return false;
}

/// Steadies one number: firm when it hardly moves, so a still face does not
/// shimmer, and loose when it moves fast, so the frame does not trail behind
/// (the "One Euro" filter, Casiez et al. 2012).
class SteadyValue {
  SteadyValue({required this.minCutoff, required this.beta});

  /// Hertz let through at rest.
  final double minCutoff;

  /// How much speed loosens it.
  final double beta;

  double? _value;
  double _speed = 0;

  static double _weight(double cutoff, double dt) {
    final double r = 2 * math.pi * cutoff * dt;
    return r / (r + 1);
  }

  double next(double raw, double dt) {
    final double? last = _value;
    if (last == null) return _value = raw;
    _speed += _weight(1, dt) * ((raw - last) / dt - _speed);
    return _value =
        last + _weight(minCutoff + beta * _speed.abs(), dt) * (raw - last);
  }
}

/// Steadies a whole [HeadPose] over time.
class HeadPoseSteadier {
  late SteadyValue _x, _y, _size, _yaw, _pitch, _roll;
  Duration? _last;

  HeadPoseSteadier() {
    reset();
  }

  void reset() {
    _last = null;
    _x = SteadyValue(minCutoff: 1.5, beta: 5);
    _y = SteadyValue(minCutoff: 1.5, beta: 5);
    _size = SteadyValue(minCutoff: 0.8, beta: 3);
    _yaw = SteadyValue(minCutoff: 1.0, beta: 3);
    _pitch = SteadyValue(minCutoff: 0.7, beta: 2);
    _roll = SteadyValue(minCutoff: 1.2, beta: 4);
  }

  /// [at] is any clock that only goes forward.
  HeadPose next(HeadPose raw, Duration at) {
    final Duration? last = _last;
    // Away for a moment: start fresh rather than fly in from the old place.
    if (last != null && at - last > const Duration(milliseconds: 500)) reset();
    final double dt = _last == null
        ? 1 / 30
        : ((at - _last!).inMicroseconds / 1e6).clamp(1 / 120, 0.2);
    _last = at;
    // Positions are steadied in units of the eye distance, so near and far
    // faces behave alike.
    final double unit = raw.pxPerMm * raw.eyeDistanceMm;
    return HeadPose(
      eyes: Offset(
        _x.next(raw.eyes.dx / unit, dt) * unit,
        _y.next(raw.eyes.dy / unit, dt) * unit,
      ),
      // Steadied as the eye distance in pixels, so changing the pupil distance
      // shows at once.
      pxPerMm: math.exp(_size.next(math.log(unit), dt)) / raw.eyeDistanceMm,
      yaw: _yaw.next(raw.yaw, dt),
      pitch: _pitch.next(raw.pitch, dt),
      roll: _roll.next(raw.roll, dt),
      distanceMm: raw.distanceMm,
      eyeDistanceMm: raw.eyeDistanceMm,
      headScale: raw.headScale,
    );
  }
}
