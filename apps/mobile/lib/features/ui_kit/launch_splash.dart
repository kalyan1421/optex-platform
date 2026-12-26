import 'package:flutter/material.dart';

import '../../core/widgets/optex_logo.dart';

/// The brief branded moment when the app opens: the logo settles in, a glint
/// passes across it like light on a lens, and the whole layer fades away to
/// reveal the first screen, which has been building underneath all along.
///
/// Mounted once above the router, so it runs on a cold start only — never on
/// a tab switch or a return from the background. Skipped entirely when the
/// person has asked for reduced motion.
class LaunchSplash extends StatefulWidget {
  const LaunchSplash({super.key, required this.child});

  final Widget child;

  static const Duration total = Duration(milliseconds: 1500);

  @override
  State<LaunchSplash> createState() => _LaunchSplashState();
}

class _LaunchSplashState extends State<LaunchSplash>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: LaunchSplash.total,
  );
  bool _done = false;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    if (MediaQuery.maybeDisableAnimationsOf(context) ?? false) {
      _done = true;
      return;
    }
    _controller.forward().whenCompleteOrCancel(() {
      if (mounted) setState(() => _done = true);
    });
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final Animation<double> settle = CurvedAnimation(
      parent: _controller,
      curve: const Interval(0, 0.4, curve: Curves.easeOutBack),
    );
    final Animation<double> appear = CurvedAnimation(
      parent: _controller,
      curve: const Interval(0, 0.25, curve: Curves.easeOut),
    );
    final Animation<double> glint = CurvedAnimation(
      parent: _controller,
      curve: const Interval(0.35, 0.7, curve: Curves.easeInOut),
    );
    final Animation<double> leave = CurvedAnimation(
      parent: _controller,
      curve: const Interval(0.75, 1, curve: Curves.easeIn),
    );
    final Color background = Theme.of(context).scaffoldBackgroundColor;

    return Stack(
      children: <Widget>[
        // In the same place before and after, or the app would be built again
        // as the logo leaves.
        Positioned.fill(child: widget.child),
        if (!_done)
          Positioned.fill(
            child: AnimatedBuilder(
              animation: _controller,
              builder: (BuildContext context, Widget? logo) => Opacity(
                opacity: 1 - leave.value,
                child: ColoredBox(
                  color: background,
                  child: Center(
                    child: Transform.scale(
                      // Settles in, then eases forward a touch as it leaves.
                      scale: 0.82 + 0.18 * settle.value + 0.06 * leave.value,
                      child: Opacity(
                        opacity: appear.value,
                        child: ShaderMask(
                          blendMode: BlendMode.srcATop,
                          shaderCallback: (Rect bounds) => LinearGradient(
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                            colors: <Color>[
                              Colors.transparent,
                              Colors.white.withValues(alpha: 0.55),
                              Colors.transparent,
                            ],
                            stops: <double>[
                              (glint.value * 1.4 - 0.4).clamp(0, 1).toDouble(),
                              (glint.value * 1.4 - 0.2).clamp(0, 1).toDouble(),
                              (glint.value * 1.4).clamp(0, 1).toDouble(),
                            ],
                          ).createShader(bounds),
                          child: logo,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              child: const OptexLogo(height: 88),
            ),
          ),
      ],
    );
  }
}
