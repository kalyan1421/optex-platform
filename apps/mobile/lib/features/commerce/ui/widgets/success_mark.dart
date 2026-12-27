import 'dart:math' as math;
import 'dart:ui' show PathMetric;

import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';

/// How the particles leave the mark once the check is drawn.
enum SuccessBurst {
  /// No particles.
  none,

  /// A small ring of dots flying out — a quiet "done" (promo applied).
  sparks,

  /// Little paper rectangles that fly out, spin and fall — an order placed.
  confetti,
}

/// A circle that draws itself, then a check inside it, then a small burst.
///
/// Drawn in code rather than shipped as an animation file, so it takes the
/// theme's colours and costs nothing to download. With reduced motion on it
/// appears finished, without the burst.
class SuccessMark extends StatefulWidget {
  const SuccessMark({
    super.key,
    this.size = 96,
    this.color,
    this.burst = SuccessBurst.sparks,
  });

  final double size;

  /// Stroke colour; defaults to the success token.
  final Color? color;
  final SuccessBurst burst;

  @override
  State<SuccessMark> createState() => _SuccessMarkState();
}

class _SuccessMarkState extends State<SuccessMark>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1400),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _controller.value = 1;
    } else if (_controller.isDismissed) {
      _controller.forward();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final Color tone = widget.color ?? AppColors.success.tone(context);
    // The burst spills outside the circle, so the canvas is larger than it.
    final double canvas = widget.size * 2;
    return ExcludeSemantics(
      child: SizedBox(
        width: widget.size,
        height: widget.size,
        child: OverflowBox(
          maxWidth: canvas,
          maxHeight: canvas,
          child: AnimatedBuilder(
            animation: _controller,
            builder: (BuildContext context, _) => CustomPaint(
              size: Size.square(canvas),
              painter: SuccessMarkPainter(
                t: _controller.value,
                tone: tone,
                particles: <Color>[
                  scheme.primary,
                  scheme.secondary,
                  tone,
                  AppColors.warning,
                ],
                burst: widget.burst,
                radius: widget.size / 2,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Paints [SuccessMark] at progress [t] (0..1). Public for golden-free tests.
class SuccessMarkPainter extends CustomPainter {
  SuccessMarkPainter({
    required this.t,
    required this.tone,
    required this.particles,
    required this.burst,
    required this.radius,
  });

  final double t;
  final Color tone;
  final List<Color> particles;
  final SuccessBurst burst;
  final double radius;

  /// Progress of one phase that runs from [start] to [end] of the timeline.
  static double phase(double t, double start, double end) =>
      ((t - start) / (end - start)).clamp(0.0, 1.0);

  @override
  void paint(Canvas canvas, Size size) {
    final Offset c = size.center(Offset.zero);
    final double stroke = math.max(3, radius * 0.08);
    final double ring = phase(t, 0, 0.35);
    final double tick = Curves.easeOut.transform(phase(t, 0.3, 0.55));
    final double fly = phase(t, 0.45, 1);

    // Soft fill grows in under the ring.
    final Paint fill = Paint()
      ..color = tone.withValues(alpha: 0.12 * Curves.easeOut.transform(ring));
    canvas.drawCircle(c, radius * (0.8 + 0.2 * ring), fill);

    // The ring draws itself clockwise from the top.
    final Paint line = Paint()
      ..color = tone
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(
      Rect.fromCircle(center: c, radius: radius - stroke / 2),
      -math.pi / 2,
      2 * math.pi * Curves.easeInOut.transform(ring),
      false,
      line,
    );

    // The check, drawn along its own path.
    if (tick > 0) {
      final Path check = Path()
        ..moveTo(c.dx - radius * 0.36, c.dy + radius * 0.02)
        ..lineTo(c.dx - radius * 0.1, c.dy + radius * 0.28)
        ..lineTo(c.dx + radius * 0.4, c.dy - radius * 0.26);
      final Path drawn = Path();
      for (final PathMetric m in check.computeMetrics()) {
        drawn.addPath(m.extractPath(0, m.length * tick), Offset.zero);
      }
      canvas.drawPath(drawn, line);
    }

    if (burst == SuccessBurst.none || fly <= 0 || fly >= 1) return;
    final double out = Curves.easeOutCubic.transform(fly);
    final double fade = 1 - Curves.easeIn.transform(fly);
    const int count = 14;
    for (int i = 0; i < count; i++) {
      final double angle = (2 * math.pi / count) * i + (i.isEven ? 0.12 : -0.1);
      final double reach = radius * (1.05 + (0.55 + 0.25 * (i % 3) / 2) * out);
      final Paint p = Paint()
        ..color = particles[i % particles.length].withValues(alpha: fade);
      Offset at = c + Offset(math.cos(angle), math.sin(angle)) * reach;
      if (burst == SuccessBurst.sparks) {
        canvas.drawCircle(at, stroke * 0.55 * (1 - 0.4 * fly), p);
      } else {
        // Confetti drifts down as it slows, and tumbles.
        at = at.translate(0, radius * 0.35 * fly * fly);
        canvas
          ..save()
          ..translate(at.dx, at.dy)
          ..rotate(angle + fly * math.pi * (i.isEven ? 2 : -2));
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromCenter(
              center: Offset.zero,
              width: stroke * 1.8,
              height: stroke * 0.9,
            ),
            Radius.circular(stroke * 0.2),
          ),
          p,
        );
        canvas.restore();
      }
    }
  }

  @override
  bool shouldRepaint(SuccessMarkPainter old) =>
      old.t != t || old.tone != tone || old.burst != burst;
}
