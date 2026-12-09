import 'package:flutter/material.dart';

import '../../../ui_kit/phosphor.dart';
import 'catalog_sizes.dart';

/// A frame-front silhouette for a shape name, drawn in code.
///
/// Used on the filter page's shape cards so "Cat-eye" looks like one without
/// shipping artwork. Shape names come from the catalogue as free text, so
/// matching is by keyword; anything unrecognised falls back to a generic
/// glasses glyph rather than a wrong drawing.
class FrameShapeGlyph extends StatelessWidget {
  const FrameShapeGlyph({super.key, required this.shape, required this.color});

  final String shape;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final _Lens? lens = _Lens.forName(shape);
    if (lens == null) {
      return Icon(
        PhosphorIconsLight.eyeglasses,
        size: CatalogSizes.shapeGlyphWidth * 0.6,
        color: color,
      );
    }
    return ExcludeSemantics(
      child: CustomPaint(
        size: const Size(
          CatalogSizes.shapeGlyphWidth,
          CatalogSizes.shapeGlyphHeight,
        ),
        painter: _FramePainter(lens: lens, color: color),
      ),
    );
  }
}

enum _Lens {
  round,
  oval,
  square,
  rectangle,
  catEye,
  aviator,
  browline,
  geometric;

  static _Lens? forName(String raw) {
    final String s = raw.toLowerCase();
    if (s.contains('cat')) return _Lens.catEye;
    if (s.contains('aviator') || s.contains('pilot')) return _Lens.aviator;
    if (s.contains('round') || s.contains('circle')) return _Lens.round;
    if (s.contains('oval')) return _Lens.oval;
    if (s.contains('rect')) return _Lens.rectangle;
    if (s.contains('square')) return _Lens.square;
    if (s.contains('wayfarer') ||
        s.contains('browline') ||
        s.contains('club')) {
      return _Lens.browline;
    }
    if (s.contains('geometric') ||
        s.contains('hexagon') ||
        s.contains('octagon')) {
      return _Lens.geometric;
    }
    return null;
  }

  /// The left lens in a unit square, its outer edge on the left. The right
  /// lens is the mirror image.
  Path unitPath() {
    switch (this) {
      case _Lens.round:
        return Path()..addOval(const Rect.fromLTWH(0.1, 0, 0.8, 1));
      case _Lens.oval:
        return Path()..addOval(const Rect.fromLTWH(0, 0.1, 1, 0.8));
      case _Lens.square:
        return Path()..addRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(0.08, 0, 0.84, 1),
            const Radius.circular(0.16),
          ),
        );
      case _Lens.rectangle:
        return Path()..addRRect(
          RRect.fromRectAndRadius(
            const Rect.fromLTWH(0, 0.18, 1, 0.66),
            const Radius.circular(0.12),
          ),
        );
      case _Lens.catEye:
        return Path()
          ..moveTo(0, 0)
          ..quadraticBezierTo(0.5, 0.12, 1, 0.2)
          ..quadraticBezierTo(1.02, 0.9, 0.62, 0.95)
          ..quadraticBezierTo(0.12, 1, 0.04, 0.45)
          ..close();
      case _Lens.aviator:
        return Path()
          ..moveTo(0.02, 0.08)
          ..lineTo(0.98, 0.08)
          ..quadraticBezierTo(1.02, 0.85, 0.62, 0.98)
          ..quadraticBezierTo(0.06, 1, 0, 0.4)
          ..close();
      case _Lens.browline:
        return Path()
          ..moveTo(0, 0.04)
          ..lineTo(1, 0.1)
          ..lineTo(0.9, 0.92)
          ..quadraticBezierTo(0.5, 1, 0.12, 0.88)
          ..close();
      case _Lens.geometric:
        return Path()
          ..moveTo(0.25, 0)
          ..lineTo(0.75, 0)
          ..lineTo(1, 0.5)
          ..lineTo(0.75, 1)
          ..lineTo(0.25, 1)
          ..lineTo(0, 0.5)
          ..close();
    }
  }
}

class _FramePainter extends CustomPainter {
  const _FramePainter({required this.lens, required this.color});

  final _Lens lens;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final Paint stroke = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.6
      ..strokeJoin = StrokeJoin.round;

    final double bridge = size.width * 0.14;
    final double lensWidth = (size.width - bridge) / 2;
    final double top = size.height * 0.08;
    final double lensHeight = size.height * 0.84;
    final Path unit = lens.unitPath();

    final Matrix4 left = Matrix4.identity()
      ..translateByDouble(0, top, 0, 1)
      ..scaleByDouble(lensWidth, lensHeight, 1, 1);
    final Matrix4 right = Matrix4.identity()
      ..translateByDouble(size.width, top, 0, 1)
      ..scaleByDouble(-lensWidth, lensHeight, 1, 1);

    canvas
      ..drawPath(unit.transform(left.storage), stroke)
      ..drawPath(unit.transform(right.storage), stroke);

    final double bridgeY = top + lensHeight * 0.3;
    canvas.drawPath(
      Path()
        ..moveTo(lensWidth, bridgeY)
        ..quadraticBezierTo(
          size.width / 2,
          top + lensHeight * 0.08,
          size.width - lensWidth,
          bridgeY,
        ),
      stroke,
    );
  }

  @override
  bool shouldRepaint(covariant _FramePainter oldDelegate) =>
      oldDelegate.lens != lens || oldDelegate.color != color;
}
