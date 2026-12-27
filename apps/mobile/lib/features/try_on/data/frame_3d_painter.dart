import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/painting.dart';

import '../domain/frame_model.dart';
import '../domain/head_pose.dart';

/// Millimetres from the eyelids to the back of the frame.
const double _vertexMm = 14;

/// The front curves round the face with about this radius…
const double _wrapRadiusMm = 300;

/// …and leans in at the bottom by about 8 degrees.
const double _leanPerMm = 0.14;

/// How thick the front is.
const double _thicknessMm = 4;
const int _thicknessSteps = 4;

/// The top of the ear, behind the eyes and out from the middle.
const double _earZ = -85;
const double _earX = 77;

const int _across = 24;
const int _down = 6;
const int _alongArm = 28;

/// The pictures of one frame, ready to draw.
class FrameParts {
  const FrameParts({required this.front, this.arm, this.model});

  final ui.Image front;
  final ui.Image? arm;

  /// Null for a frame that only has the flat overlay.
  final FrameModel? model;

  void dispose() {
    front.dispose();
    arm?.dispose();
  }
}

/// Draws a frame in 3D on a head: arms first (the head hides what is behind
/// it), the shadow it casts, its thickness, the lenses, and the front.
void paintFrame3d(
  Canvas canvas,
  FrameParts parts,
  HeadPose pose, {
  double scale = 1,
  double drop = 0,
}) {
  final FrameModel model = parts.model!;
  final Projector p = pose.projector();
  final double w = model.widthMm * scale;
  final double h = w * model.aspect;
  // [drop] moves it down the nose.
  final double eyeLine = model.eyeLine - drop / h;

  // The arms meet this customer's temples, not an average head's.
  final double earX = math.max(_earX * pose.headScale, w * 0.495);

  double frontZ(double x, double y) =>
      _vertexMm - x * x / (2 * _wrapRadiusMm) - y * _leanPerMm;

  ui.Vertices front({
    double back = 0,
    double drop = 0,
    Color? tint,
    bool onSkin = false,
  }) {
    final Float32List at = Float32List((_across + 1) * (_down + 1) * 2);
    final Float32List from = Float32List(at.length);
    final Int32List? colors = tint == null && !onSkin
        ? null
        : Int32List(at.length ~/ 2);
    int i = 0;
    for (int r = 0; r <= _down; r++) {
      final double v = r / _down;
      final double y = (v - eyeLine) * h;
      for (int c = 0; c <= _across; c++) {
        final double u = c / _across;
        final double x = (u - 0.5) * w;
        final Offset o = p.project(x, y + drop, frontZ(x, y) - back);
        at[i] = o.dx;
        at[i + 1] = o.dy;
        from[i] = u * parts.front.width;
        from[i + 1] = v * parts.front.height;
        // A shadow ends with the face: none on the wall behind.
        colors?[i ~/ 2] = onSkin
            ? Color.fromRGBO(
                255,
                255,
                255,
                ((66 - x.abs()) / 16).clamp(0.0, 1.0),
              ).toARGB32()
            : tint!.toARGB32();
        i += 2;
      }
    }
    return ui.Vertices.raw(
      VertexMode.triangles,
      at,
      textureCoordinates: from,
      indices: _frontIndices,
      colors: colors,
    );
  }

  final ui.Image? arm = parts.arm;
  if (arm != null) {
    final Paint paint = _texture(arm);
    final double hingeY =
        ((model.hingeTop + model.hingeBottom) / 2 - eyeLine) * h;
    final double hingeH = (model.hingeBottom - model.hingeTop) * h;
    final Point3 camera = p.camera;
    for (final int side in const <int>[-1, 1]) {
      final ui.Vertices? v = _arm(
        p,
        camera,
        side,
        arm,
        hinge: Point3(
          side * w * 0.495,
          hingeY,
          frontZ(w / 2, hingeY) - _thicknessMm / 2,
        ),
        earX: earX,
        headScale: pose.headScale,
        startHeight: (hingeH * 0.85).clamp(3.5, 9.0),
      );
      if (v == null) continue;
      canvas.drawVertices(v, BlendMode.modulate, paint);
      v.dispose();
    }
  }

  final Paint texture = _texture(parts.front);

  // The shadow: the same shape, on the skin behind and a little below.
  final double blur = 2.4 * pose.pxPerMm;
  final Rect area = Rect.fromCircle(
    center: pose.eyes,
    radius: w * pose.pxPerMm,
  );
  canvas.saveLayer(
    area,
    Paint()
      ..imageFilter = ui.ImageFilter.blur(sigmaX: blur, sigmaY: blur)
      ..colorFilter = const ColorFilter.mode(
        Color(0x44000000),
        BlendMode.srcIn,
      ),
  );
  _draw(canvas, front(back: 11, drop: 3.5, onSkin: true), texture);
  canvas.restore();

  // Its thickness: darker copies from the back forward.
  for (int s = _thicknessSteps; s >= 1; s--) {
    _draw(
      canvas,
      front(
        back: _thicknessMm * s / _thicknessSteps,
        tint: const Color(0xFF8C8C8C),
      ),
      texture,
    );
  }

  _lenses(canvas, model, (Offset q) {
    final double x = (q.dx - 0.5) * w;
    final double y = (q.dy - eyeLine) * h;
    return p.project(x, y, frontZ(x, y) - _thicknessMm / 2);
  }, pose.yaw);

  _draw(canvas, front(), texture);
}

void _draw(Canvas canvas, ui.Vertices v, Paint paint) {
  canvas.drawVertices(v, BlendMode.modulate, paint);
  v.dispose();
}

Paint _texture(ui.Image image) => Paint()
  ..isAntiAlias = true
  ..shader = ui.ImageShader(
    image,
    TileMode.clamp,
    TileMode.clamp,
    _noTransform,
    filterQuality: FilterQuality.medium,
  );

final Float64List _noTransform = Float64List.fromList(<double>[
  for (int i = 0; i < 16; i++) i % 5 == 0 ? 1 : 0,
]);

final Uint16List _frontIndices = _grid(_across, _down);
final Uint16List _armIndices = _grid(_alongArm, 1);

Uint16List _grid(int across, int down) {
  final List<int> out = <int>[];
  for (int r = 0; r < down; r++) {
    for (int c = 0; c < across; c++) {
      final int a = r * (across + 1) + c;
      final int b = a + across + 1;
      out.addAll(<int>[a, a + 1, b, a + 1, b + 1, b]);
    }
  }
  return Uint16List.fromList(out);
}

/// One arm as a strip from the hinge to the ear, or null when the head hides
/// all of it.
ui.Vertices? _arm(
  Projector p,
  Point3 camera,
  int side,
  ui.Image image, {
  required Point3 hinge,
  required double earX,
  required double headScale,
  required double startHeight,
}) {
  const int n = _alongArm + 1;
  final List<double> seen = <double>[];
  final List<Point3> line = <Point3>[];
  for (int i = 0; i < n; i++) {
    final double t = i / _alongArm;
    final Point3 q = Point3(
      // Out to the head's width early on, then along it.
      hinge.x + (side * earX - hinge.x) * math.sin(t * math.pi / 2),
      hinge.y + 4 * t * t,
      hinge.z + (_earZ - hinge.z) * t,
    );
    line.add(q);
    seen.add(hiddenByHead(q, camera, headScale: headScale) ? 0 : 1);
  }
  if (!seen.contains(1)) return null;

  final Float32List at = Float32List(n * 4);
  final Float32List from = Float32List(n * 4);
  final Int32List colors = Int32List(n * 2);
  for (int i = 0; i < n; i++) {
    final double t = i / _alongArm;
    // A soft edge where the head begins to cover it, and at the ear.
    double alpha = 0;
    for (int k = -1; k <= 1; k++) {
      alpha += seen[(i + k).clamp(0, n - 1)] / 3;
    }
    alpha *= ((1 - t) / 0.12).clamp(0.0, 1.0);
    final double half = (startHeight + (5.5 - startHeight) * t) / 2;
    final Point3 q = line[i];
    final Offset top = p.project(q.x, q.y - half, q.z);
    final Offset bottom = p.project(q.x, q.y + half, q.z);
    at
      ..[i * 2] = top.dx
      ..[i * 2 + 1] = top.dy
      ..[(n + i) * 2] = bottom.dx
      ..[(n + i) * 2 + 1] = bottom.dy;
    final double u = t * image.width;
    from
      ..[i * 2] = u
      ..[(n + i) * 2] = u
      ..[(n + i) * 2 + 1] = image.height.toDouble();
    colors[i] = colors[n + i] = Color.fromRGBO(225, 225, 225, alpha).toARGB32();
  }
  return ui.Vertices.raw(
    VertexMode.triangles,
    at,
    textureCoordinates: from,
    colors: colors,
    indices: _armIndices,
  );
}

/// Clear lenses: a trace of white, and a band of light that slides across as
/// the head turns.
void _lenses(
  Canvas canvas,
  FrameModel model,
  Offset Function(Offset) place,
  double yaw,
) {
  for (final List<Offset> outline in model.lenses) {
    final Path path = Path()
      ..addPolygon(outline.map(place).toList(growable: false), true);
    final Rect r = path.getBounds();
    final double shift = yaw * 1.6;
    canvas
      ..drawPath(path, Paint()..color = const Color(0x0AFFFFFF))
      ..drawPath(
        path,
        Paint()
          ..shader = ui.Gradient.linear(
            r.topLeft + Offset(r.width * shift, 0),
            r.bottomRight + Offset(r.width * shift, 0),
            const <Color>[
              Color(0x00FFFFFF),
              Color(0x18FFFFFF),
              Color(0x0AFFFFFF),
              Color(0x00FFFFFF),
            ],
            const <double>[0.18, 0.3, 0.42, 0.5],
          ),
      );
  }
}
