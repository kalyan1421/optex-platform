import 'dart:async';

import 'package:flutter/material.dart';

import 'ui_tokens.dart';

/// Shrinks its child slightly while pressed, so a tap on a card or tile is
/// felt before the next screen arrives. Wrap the tappable surface; this does
/// not handle the tap itself.
class PressScale extends StatefulWidget {
  const PressScale({super.key, required this.child, this.scale = 0.97});

  final Widget child;
  final double scale;

  @override
  State<PressScale> createState() => _PressScaleState();
}

class _PressScaleState extends State<PressScale> {
  bool _down = false;

  void _set(bool down) {
    if (_down != down) setState(() => _down = down);
  }

  @override
  Widget build(BuildContext context) => Listener(
    onPointerDown: (_) => _set(true),
    onPointerUp: (_) => _set(false),
    onPointerCancel: (_) => _set(false),
    child: AnimatedScale(
      scale: _down && !MediaQuery.disableAnimationsOf(context)
          ? widget.scale
          : 1,
      duration: AppMotion.fast,
      curve: AppMotion.enter,
      child: widget.child,
    ),
  );
}

/// Fades and lifts its child into place once, after `index` stagger steps.
/// For the first screenful of a list or a stack of home sections.
class FadeSlideIn extends StatefulWidget {
  const FadeSlideIn({super.key, required this.child, this.index = 0});

  final Widget child;
  final int index;

  @override
  State<FadeSlideIn> createState() => _FadeSlideInState();
}

class _FadeSlideInState extends State<FadeSlideIn>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: AppMotion.slow,
  );
  Timer? _timer;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _controller.value = 1;
      return;
    }
    if (_controller.isDismissed && _timer == null) {
      // Capped, so item 40 of a long list does not wait two seconds.
      final int steps = widget.index.clamp(0, 8);
      _timer = Timer(AppMotion.stagger * steps, () {
        if (mounted) _controller.forward();
      });
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final Animation<double> curved = CurvedAnimation(
      parent: _controller,
      curve: AppMotion.enter,
    );
    return FadeTransition(
      opacity: curved,
      child: SlideTransition(
        position: curved.drive(
          Tween<Offset>(begin: const Offset(0, 0.06), end: Offset.zero),
        ),
        child: widget.child,
      ),
    );
  }
}
