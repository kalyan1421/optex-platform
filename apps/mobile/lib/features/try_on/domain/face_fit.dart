import 'dart:math' as math;
import 'dart:ui';

import 'frame_model.dart';
import 'head_pose.dart';

/// The outline of a face, sized in eye distances (pupil to pupil = 1), so it
/// does not depend on how near the camera is.
class FaceMeasure {
  const FaceMeasure({
    required this.cheeks,
    required this.forehead,
    required this.jaw,
    required this.length,
  });

  /// The widest part, between the temples and the cheekbones.
  final double cheeks;
  final double forehead;
  final double jaw;
  final double length;

  /// How far behind the eyes the edge of the face lies. It is further from the
  /// camera than the eyes, so it looks smaller than it is.
  static const double _edgeBehindMm = 40;

  /// Null when the outline cannot be a face seen from the front.
  static FaceMeasure? fromOutline(
    List<Offset> outline,
    Offset eyeA,
    Offset eyeB, {
    double distanceMm = 450,
  }) {
    final double unit = (eyeB - eyeA).distance;
    if (outline.length < 12 || unit <= 0) return null;
    final (Offset a, Offset b) = eyeA.dx <= eyeB.dx
        ? (eyeA, eyeB)
        : (eyeB, eyeA);
    final Offset middle = (a + b) / 2;
    final double tilt = math.atan2(b.dy - a.dy, b.dx - a.dx);
    final double c = math.cos(-tilt);
    final double s = math.sin(-tilt);
    // Upright, from between the eyes, in eye distances.
    final List<Offset> points = <Offset>[
      for (final Offset p in outline)
        Offset(
          ((p.dx - middle.dx) * c - (p.dy - middle.dy) * s) / unit,
          ((p.dx - middle.dx) * s + (p.dy - middle.dy) * c) / unit,
        ),
    ];
    double top = 0;
    double chin = 0;
    for (final Offset p in points) {
      top = math.min(top, p.dy);
      chin = math.max(chin, p.dy);
    }
    if (chin < 0.8 || top > -0.2) return null;

    double widthAt(double y) {
      double left = 0;
      double right = 0;
      for (int i = 0; i < points.length; i++) {
        final Offset p = points[i];
        final Offset q = points[(i + 1) % points.length];
        if ((p.dy - y) * (q.dy - y) > 0 || p.dy == q.dy) continue;
        final double x = p.dx + (q.dx - p.dx) * (y - p.dy) / (q.dy - p.dy);
        left = math.min(left, x);
        right = math.max(right, x);
      }
      return right - left;
    }

    final double nearer = (distanceMm + _edgeBehindMm) / distanceMm;
    double cheeks = 0;
    for (double y = -0.1; y <= 0.6; y += 0.1) {
      cheeks = math.max(cheeks, widthAt(y));
    }
    final FaceMeasure m = FaceMeasure(
      cheeks: cheeks * nearer,
      forehead: widthAt(top * 0.65) * nearer,
      jaw: widthAt(chin * 0.72) * nearer,
      length: chin - top,
    );
    return m.cheeks > 1.5 && m.cheeks < 3.2 ? m : null;
  }

  /// The middle of several looks: one blink or blur does not move it.
  static FaceMeasure? median(List<FaceMeasure> all) {
    if (all.isEmpty) return null;
    double mid(double Function(FaceMeasure) of) {
      final List<double> v = all.map(of).toList()..sort();
      return (v[(v.length - 1) ~/ 2] + v[v.length ~/ 2]) / 2;
    }

    return FaceMeasure(
      cheeks: mid((FaceMeasure m) => m.cheeks),
      forehead: mid((FaceMeasure m) => m.forehead),
      jaw: mid((FaceMeasure m) => m.jaw),
      length: mid((FaceMeasure m) => m.length),
    );
  }

  double widthMm(double eyeDistanceMm) => cheeks * eyeDistanceMm;

  /// How wide the head is next to the one the drawing was set up for, so the
  /// arms run along this customer's temples.
  double headScale(double eyeDistanceMm) =>
      (widthMm(eyeDistanceMm) / kUsualFaceWidthMm).clamp(0.85, 1.18);

  FaceShape get shape {
    final double tall = length / cheeks;
    final double jawShare = jaw / cheeks;
    final double foreheadShare = forehead / cheeks;
    if (tall > 1.28) return FaceShape.long;
    if (foreheadShare - jawShare > 0.14) return FaceShape.heart;
    if (jawShare > 0.82) {
      return tall < 1.08 ? FaceShape.square : FaceShape.oval;
    }
    return tall < 1.05 ? FaceShape.round : FaceShape.oval;
  }
}

enum FaceShape {
  oval('oval', <String>['wayfarer', 'square', 'geometric', 'rectangle']),
  round('round', <String>['rectangle', 'square', 'wayfarer', 'browline']),
  square('square', <String>['round', 'browline', 'cat-eye']),
  heart('heart-shaped', <String>['round', 'wayfarer', 'cat-eye']),
  long('long', <String>['square', 'wayfarer', 'browline']);

  const FaceShape(this.label, this.suits);

  final String label;

  /// Frame shapes opticians usually suggest first.
  final List<String> suits;
}

const List<String> _shapes = <String>[
  'rectangle',
  'square',
  'round',
  'wayfarer',
  'browline',
  'cat-eye',
  'geometric',
  'aviator',
  'oval',
];

/// The frame's shape, which the shop's own addresses always name.
String? frameShapeOf(String slug) {
  String? found;
  int at = slug.length;
  for (final String s in _shapes) {
    final int i = slug.indexOf(s);
    if (i >= 0 && i < at) {
      at = i;
      found = s;
    }
  }
  return found;
}

enum FitLevel { best, good, tooWide, tooNarrow }

/// How well a frame's width suits a face: a frame should be about as wide as
/// the face at the temples.
class FrameFit {
  const FrameFit(this.percent, this.level);

  final int percent;
  final FitLevel level;

  /// Null when the shop does not list the frame's size.
  static FrameFit? of(FrameModel? frame, double faceWidthMm) {
    if (frame == null || !frame.sized || faceWidthMm <= 0) return null;
    final double off = frame.widthMm / faceWidthMm - 1;
    // Within 2 % nobody can tell; from there each per cent costs five points.
    final double over = math.max(0, off.abs() - 0.02);
    final int percent = (98 - over * 500).round().clamp(30, 98);
    return FrameFit(
      percent,
      percent >= 85
          ? FitLevel.best
          : percent >= 70
          ? FitLevel.good
          : off > 0
          ? FitLevel.tooWide
          : FitLevel.tooNarrow,
    );
  }
}

/// Frames of the same shape as [slug], itself first.
List<String> similarFrames(List<String> slugs, String slug) => <String>[
  slug,
  for (final String s in slugs)
    if (s != slug && frameShapeOf(s) == frameShapeOf(slug)) s,
];

/// Frames that fit, best first; a shape that suits the face breaks near ties.
/// Frames without a listed size cannot be promised to fit, so they are left
/// out.
List<String> recommendedFrames(
  List<String> slugs,
  Map<String, FrameModel> models,
  FaceMeasure face,
  double eyeDistanceMm,
) {
  final Map<String, double> score = <String, double>{};
  for (final String s in slugs) {
    final FrameFit? fit = FrameFit.of(models[s], face.widthMm(eyeDistanceMm));
    if (fit == null || fit.percent < 70) continue;
    final bool suits = face.shape.suits.contains(frameShapeOf(s));
    score[s] = fit.percent + (suits ? 8 : 0);
  }
  return score.keys.toList()..sort((String a, String b) {
    final int by = score[b]!.compareTo(score[a]!);
    return by != 0 ? by : a.compareTo(b);
  });
}
