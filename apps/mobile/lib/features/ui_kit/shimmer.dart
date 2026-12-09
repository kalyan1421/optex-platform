import 'package:flutter/material.dart';

import '../../core/theme/app_spacing.dart';
import 'ui_tokens.dart';

/// A light band that sweeps across its placeholder children while content
/// loads.
///
/// One ticker for the whole group, however many boxes sit inside it, so a grid
/// of twenty placeholders costs the same as one. With reduced motion on, the
/// boxes simply sit still.
class Shimmer extends StatefulWidget {
  const Shimmer({super.key, required this.child});

  final Widget child;

  @override
  State<Shimmer> createState() => _ShimmerState();
}

class _ShimmerState extends State<Shimmer> with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: AppMotion.shimmer,
  )..repeat();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (MediaQuery.disableAnimationsOf(context)) return widget.child;
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final Color base = scheme.surfaceContainerHighest;
    final Color highlight = Color.lerp(base, scheme.surface, 0.75)!;

    return AnimatedBuilder(
      animation: _controller,
      child: widget.child,
      builder: (BuildContext context, Widget? child) {
        final double t = _controller.value;
        return ShaderMask(
          blendMode: BlendMode.srcATop,
          shaderCallback: (Rect bounds) => LinearGradient(
            begin: Alignment.centerLeft,
            end: Alignment.centerRight,
            colors: <Color>[base, highlight, base],
            stops: const <double>[0.35, 0.5, 0.65],
            transform: _SlideGradient(t),
          ).createShader(bounds),
          child: child,
        );
      },
    );
  }
}

class _SlideGradient extends GradientTransform {
  const _SlideGradient(this.t);

  final double t;

  @override
  Matrix4 transform(Rect bounds, {TextDirection? textDirection}) =>
      Matrix4.translationValues(bounds.width * (t * 2 - 1), 0, 0);
}

/// One placeholder block. Put it inside a [Shimmer].
class ShimmerBox extends StatelessWidget {
  const ShimmerBox({
    super.key,
    this.width,
    this.height,
    this.radius = AppRadius.sm,
  });

  final double? width;
  final double? height;
  final double radius;

  @override
  Widget build(BuildContext context) => Container(
    width: width,
    height: height,
    decoration: BoxDecoration(
      color: Theme.of(context).colorScheme.surfaceContainerHighest,
      borderRadius: BorderRadius.circular(radius),
    ),
  );
}

/// A row placeholder: square thumbnail, two lines of text.
class ShimmerListTile extends StatelessWidget {
  const ShimmerListTile({super.key, this.thumbnail = 56});

  final double thumbnail;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(
      horizontal: AppSpacing.md,
      vertical: AppSpacing.sm,
    ),
    child: Row(
      children: <Widget>[
        ShimmerBox(width: thumbnail, height: thumbnail, radius: AppRadius.md),
        const SizedBox(width: AppSpacing.md),
        const Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              FractionallySizedBox(
                widthFactor: 0.7,
                child: ShimmerBox(height: 14),
              ),
              SizedBox(height: AppSpacing.sm),
              FractionallySizedBox(
                widthFactor: 0.45,
                child: ShimmerBox(height: 12),
              ),
            ],
          ),
        ),
      ],
    ),
  );
}

/// A list of [ShimmerListTile]s, for any list screen while it loads.
class ShimmerList extends StatelessWidget {
  const ShimmerList({super.key, this.count = 6, this.semanticLabel});

  final int count;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) => Semantics(
    label: semanticLabel ?? 'Loading',
    liveRegion: true,
    child: Shimmer(
      child: ListView.builder(
        physics: const NeverScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(vertical: AppSpacing.sm),
        itemCount: count,
        itemBuilder: (BuildContext context, int index) =>
            const ShimmerListTile(),
      ),
    ),
  );
}

/// A card-shaped placeholder of a given height, for summary cards.
class ShimmerCard extends StatelessWidget {
  const ShimmerCard({super.key, this.height = 120});

  final double height;

  @override
  Widget build(BuildContext context) =>
      ShimmerBox(height: height, radius: AppRadius.lg);
}
