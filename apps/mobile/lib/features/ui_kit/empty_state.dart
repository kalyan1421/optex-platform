import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'phosphor.dart';

import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'ui_tokens.dart';

/// Which illustration an empty screen shows.
enum EmptyArt {
  cart(PhosphorIconsLight.handbag),
  orders(PhosphorIconsLight.package),
  wishlist(PhosphorIconsLight.heart),
  search(PhosphorIconsLight.magnifyingGlass),
  prescriptions(PhosphorIconsLight.fileText),
  appointments(PhosphorIconsLight.calendarBlank),
  notifications(PhosphorIconsLight.bell),
  addresses(PhosphorIconsLight.mapPin),
  branches(PhosphorIconsLight.storefront),
  frames(PhosphorIconsLight.eyeglasses),
  offline(PhosphorIconsLight.cloudSlash);

  const EmptyArt(this.glyph);

  final IconData glyph;
}

/// An empty screen: an animated illustration, a title, a line of help and at
/// most one action.
///
/// The illustration is composed in code — a breathing backdrop, the subject
/// floating above its shadow, and a few twinkling sparkles — so there is no
/// asset to ship and it follows light and dark themes.
class AnimatedEmptyState extends StatelessWidget {
  const AnimatedEmptyState({
    super.key,
    required this.art,
    required this.title,
    this.message,
    this.action,
  });

  final EmptyArt art;
  final String title;
  final String? message;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            EmptyIllustration(art: art),
            const SizedBox(height: AppSpacing.lg),
            Text(
              title,
              textAlign: TextAlign.center,
              style: theme.textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w700,
              ),
            ),
            if (message != null) ...<Widget>[
              const SizedBox(height: AppSpacing.sm),
              Text(
                message!,
                textAlign: TextAlign.center,
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ],
            if (action != null) ...<Widget>[
              const SizedBox(height: AppSpacing.lg),
              action!,
            ],
          ],
        ),
      ),
    );
  }
}

/// The animated picture on its own, for screens that lay out their own text.
class EmptyIllustration extends StatefulWidget {
  const EmptyIllustration({super.key, required this.art, this.size = 168});

  final EmptyArt art;
  final double size;

  @override
  State<EmptyIllustration> createState() => _EmptyIllustrationState();
}

class _EmptyIllustrationState extends State<EmptyIllustration>
    with TickerProviderStateMixin {
  late final AnimationController _loop = AnimationController(
    vsync: this,
    duration: AppMotion.float,
  );
  late final AnimationController _entrance = AnimationController(
    vsync: this,
    duration: AppMotion.slow,
  )..forward();

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _loop.stop();
      _entrance.value = 1;
    } else if (!_loop.isAnimating) {
      _loop.repeat();
    }
  }

  @override
  void dispose() {
    _loop.dispose();
    _entrance.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final double s = widget.size;

    return ExcludeSemantics(
      child: ScaleTransition(
        scale: CurvedAnimation(
          parent: _entrance,
          curve: AppMotion.emphasized,
        ).drive(Tween<double>(begin: 0.85, end: 1)),
        child: FadeTransition(
          opacity: _entrance,
          child: SizedBox.square(
            dimension: s,
            child: AnimatedBuilder(
              animation: _loop,
              builder: (BuildContext context, _) {
                final double phase = _loop.value * 2 * math.pi;
                final double lift = math.sin(phase); // -1..1
                return Stack(
                  alignment: Alignment.center,
                  children: <Widget>[
                    // Backdrop blobs, breathing slowly out of step.
                    Transform.scale(
                      scale: 1 + 0.04 * math.sin(phase),
                      child: _Blob(
                        size: s * 0.82,
                        color: scheme.primary.withValues(alpha: 0.08),
                      ),
                    ),
                    Positioned(
                      right: s * 0.06,
                      top: s * 0.1,
                      child: Transform.scale(
                        scale: 1 + 0.08 * math.cos(phase),
                        child: _Blob(
                          size: s * 0.26,
                          color: AppColors.brandRed.withValues(alpha: 0.1),
                        ),
                      ),
                    ),
                    // Shadow: tightens as the subject rises.
                    Positioned(
                      bottom: s * 0.17,
                      child: Container(
                        width: s * (0.34 - 0.04 * lift),
                        height: s * 0.05,
                        decoration: BoxDecoration(
                          color: scheme.primary.withValues(
                            alpha: 0.12 - 0.04 * lift,
                          ),
                          borderRadius: BorderRadius.circular(AppRadius.pill),
                        ),
                      ),
                    ),
                    // The subject, floating and swaying a little.
                    Transform.translate(
                      offset: Offset(0, -s * 0.04 * lift - s * 0.04),
                      child: Transform.rotate(
                        angle: 0.05 * math.sin(phase + math.pi / 3),
                        child: Icon(
                          widget.art.glyph,
                          size: s * 0.44,
                          color: scheme.primary,
                        ),
                      ),
                    ),
                    _Sparkle(
                      left: s * 0.14,
                      top: s * 0.2,
                      size: s * 0.09,
                      twinkle: _twinkle(phase, 0),
                      color: scheme.primary,
                    ),
                    _Sparkle(
                      left: s * 0.76,
                      top: s * 0.52,
                      size: s * 0.07,
                      twinkle: _twinkle(phase, 2.1),
                      color: AppColors.brandRed,
                    ),
                    _Sparkle(
                      left: s * 0.24,
                      top: s * 0.68,
                      size: s * 0.06,
                      twinkle: _twinkle(phase, 4.2),
                      color: scheme.primary,
                    ),
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }

  /// 0..1, peaking once per loop at a different moment for each sparkle.
  double _twinkle(double phase, double offset) =>
      (math.sin(phase + offset) * 0.5 + 0.5).clamp(0, 1).toDouble();
}

class _Blob extends StatelessWidget {
  const _Blob({required this.size, required this.color});

  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(color: color, shape: BoxShape.circle),
  );
}

class _Sparkle extends StatelessWidget {
  const _Sparkle({
    required this.left,
    required this.top,
    required this.size,
    required this.twinkle,
    required this.color,
  });

  final double left;
  final double top;
  final double size;
  final double twinkle;
  final Color color;

  @override
  Widget build(BuildContext context) => Positioned(
    left: left,
    top: top,
    child: Opacity(
      opacity: 0.25 + 0.75 * twinkle,
      child: Transform.scale(
        scale: 0.6 + 0.4 * twinkle,
        child: Icon(PhosphorIconsFill.sparkle, size: size, color: color),
      ),
    ),
  );
}
