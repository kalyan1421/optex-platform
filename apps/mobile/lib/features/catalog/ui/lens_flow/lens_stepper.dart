import 'package:flutter/material.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';

/// Where one step of the lens flow stands.
enum LensStepState { done, current, upcoming, skipped }

/// The three-step header of the lens flow: numbered dots joined by lines that
/// fill as the customer moves on, with a label under each.
///
/// A finished step can be tapped to go back to it. A step the chosen lens does
/// not need (no power for non-prescription lenses) is shown muted. Holds still
/// under reduced motion.
class LensStepper extends StatelessWidget {
  const LensStepper({
    super.key,
    required this.labels,
    required this.states,
    this.onStepTap,
  }) : assert(labels.length == states.length);

  final List<String> labels;
  final List<LensStepState> states;
  final ValueChanged<int>? onStepTap;

  /// Diameter of a step dot.
  static const double dot = 26;

  @override
  Widget build(BuildContext context) {
    final int count = labels.length;
    final Duration duration = MediaQuery.disableAnimationsOf(context)
        ? Duration.zero
        : AppMotion.medium;

    final List<Widget> track = <Widget>[];
    for (int i = 0; i < count; i++) {
      track.add(
        _Dot(
          index: i,
          state: states[i],
          duration: duration,
          onTap: states[i] == LensStepState.done && onStepTap != null
              ? () => onStepTap!(i)
              : null,
        ),
      );
      if (i < count - 1) {
        track.add(
          Expanded(
            child: _Connector(
              filled: states[i] == LensStepState.done,
              duration: duration,
            ),
          ),
        );
      }
    }

    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.xs,
        AppSpacing.md,
        AppSpacing.sm,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Row(children: track),
          const SizedBox(height: AppSpacing.xs),
          Row(
            children: <Widget>[
              for (int i = 0; i < count; i++)
                Expanded(
                  child: AnimatedDefaultTextStyle(
                    duration: duration,
                    style: (theme.textTheme.labelSmall ?? const TextStyle())
                        .copyWith(
                          fontWeight: states[i] == LensStepState.current
                              ? FontWeight.w700
                              : FontWeight.w500,
                          color: switch (states[i]) {
                            LensStepState.current => theme.colorScheme.primary,
                            LensStepState.done => theme.colorScheme.onSurface,
                            _ => theme.colorScheme.onSurfaceVariant,
                          },
                        ),
                    child: Text(
                      labels[i],
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      textAlign: i == 0
                          ? TextAlign.start
                          : (i == count - 1 ? TextAlign.end : TextAlign.center),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

class _Dot extends StatelessWidget {
  const _Dot({
    required this.index,
    required this.state,
    required this.duration,
    this.onTap,
  });

  final int index;
  final LensStepState state;
  final Duration duration;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final bool done = state == LensStepState.done;
    final bool current = state == LensStepState.current;

    final Color fill = done ? scheme.primary : scheme.surface;
    final Color edge = switch (state) {
      LensStepState.done || LensStepState.current => scheme.primary,
      _ => theme.dividerColor,
    };
    final Color ink = switch (state) {
      LensStepState.current => scheme.primary,
      LensStepState.done => scheme.onPrimary,
      _ => scheme.onSurfaceVariant,
    };

    final String status = switch (state) {
      LensStepState.done => 'done',
      LensStepState.current => 'current step',
      LensStepState.upcoming => 'next',
      LensStepState.skipped => 'not needed',
    };

    return Semantics(
      label: 'Step ${index + 1}, $status',
      button: onTap != null,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: AnimatedScale(
          scale: current ? 1.08 : 1,
          duration: duration,
          curve: AppMotion.emphasized,
          child: AnimatedContainer(
            duration: duration,
            curve: AppMotion.enter,
            width: LensStepper.dot,
            height: LensStepper.dot,
            decoration: BoxDecoration(
              color: fill,
              shape: BoxShape.circle,
              border: Border.all(color: edge, width: current ? 2 : 1),
            ),
            alignment: Alignment.center,
            child: AnimatedSwitcher(
              duration: duration,
              transitionBuilder: (Widget child, Animation<double> a) =>
                  ScaleTransition(scale: a, child: child),
              child: done
                  ? Icon(
                      AppIcons.check,
                      key: const ValueKey<String>('done'),
                      size: 14,
                      color: ink,
                    )
                  : Text(
                      state == LensStepState.skipped ? '–' : '${index + 1}',
                      key: ValueKey<String>('n$index$state'),
                      style: theme.textTheme.labelMedium?.copyWith(
                        color: ink,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Connector extends StatelessWidget {
  const _Connector({required this.filled, required this.duration});

  final bool filled;
  final Duration duration;

  /// Thickness of the line between dots.
  static const double _thickness = 2;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.xs),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(AppRadius.pill),
        child: SizedBox(
          height: _thickness,
          child: Stack(
            fit: StackFit.expand,
            children: <Widget>[
              ColoredBox(color: theme.dividerColor),
              AnimatedFractionallySizedBox(
                duration: duration,
                curve: AppMotion.enter,
                alignment: Alignment.centerLeft,
                widthFactor: filled ? 1 : 0,
                child: ColoredBox(color: theme.colorScheme.primary),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
