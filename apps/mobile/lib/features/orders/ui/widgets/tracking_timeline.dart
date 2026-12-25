import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/order_tracking.dart';

/// Index of the last stage the server marked completed, or -1 for none.
///
/// Read straight off the `completed` booleans — the position is the server's,
/// this only finds it in the list.
int lastCompletedStage(List<TrackingStage> stages) {
  int last = -1;
  for (int i = 0; i < stages.length; i++) {
    if (stages[i].completed) last = i;
  }
  return last;
}

/// The latest time the server recorded against a reached stage, or null.
DateTime? latestStageTime(List<TrackingStage> stages) {
  DateTime? latest;
  for (final TrackingStage s in stages) {
    final DateTime? at = s.at;
    if (s.completed && at != null && (latest == null || at.isAfter(latest))) {
      latest = at;
    }
  }
  return latest;
}

/// The status timeline, drawn from the API's stage list and nothing else.
///
/// It reads `completed` and `current` off each [TrackingStage] and takes the
/// label the server sent. There is no status→stage table in this file, no
/// ordering rule and no "if delivered then…": the server owns the lifecycle
/// (SPEC-06 / SPEC-11 P0-5) and this widget is its renderer. Add a stage
/// server-side and it appears here with no app release.
class TrackingTimeline extends StatelessWidget {
  const TrackingTimeline({
    super.key,
    required this.stages,
    this.dimmed = false,
  });

  final List<TrackingStage> stages;

  /// Greys the whole timeline out — used when the order is cancelled and the
  /// server has deliberately lit nothing.
  final bool dimmed;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);

    if (stages.isEmpty) {
      return Text(
        'No tracking stages were returned for this order.',
        style: theme.textTheme.bodyMedium?.copyWith(
          color: theme.colorScheme.onSurfaceVariant,
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        for (int i = 0; i < stages.length; i++)
          FadeSlideIn(
            index: i,
            child: _TimelineRow(
              stage: stages[i],
              position: i + 1,
              isLast: i == stages.length - 1,
              // The connector below a node belongs to the stage that has been
              // passed, so it only fills once the NEXT stage is reached too.
              connectorFilled:
                  !dimmed &&
                  i < stages.length - 1 &&
                  stages[i].completed &&
                  stages[i + 1].completed,
              dimmed: dimmed,
            ),
          ),
      ],
    );
  }
}

class _TimelineRow extends StatelessWidget {
  const _TimelineRow({
    required this.stage,
    required this.position,
    required this.isLast,
    required this.connectorFilled,
    required this.dimmed,
  });

  final TrackingStage stage;
  final int position;
  final bool isLast;
  final bool connectorFilled;
  final bool dimmed;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final bool reached = stage.completed && !dimmed;
    final bool current = stage.current && !dimmed;
    final Color active = theme.colorScheme.primary;
    final Color idle = theme.colorScheme.outline;
    // The 32-point dot and the first line of the label share one centre.
    final double line = lineHeightOf(context, theme.textTheme.bodyLarge);

    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SizedBox(
            width: 32,
            child: Column(
              children: <Widget>[
                SizedBox(height: math.max(0, (line - 32) / 2)),
                _Node(reached: reached, current: current, position: position),
                if (!isLast)
                  Expanded(
                    child: Container(
                      width: 2,
                      margin: const EdgeInsets.symmetric(
                        vertical: AppSpacing.xs,
                      ),
                      decoration: BoxDecoration(
                        color: connectorFilled ? active : theme.dividerColor,
                        borderRadius: BorderRadius.circular(AppRadius.pill),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(
                top: math.max(0, (32 - line) / 2),
                bottom: isLast ? 0 : AppSpacing.lg,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Row(
                    children: <Widget>[
                      Flexible(
                        child: Text(
                          stage.label.isEmpty ? 'Stage $position' : stage.label,
                          style: theme.textTheme.bodyLarge?.copyWith(
                            fontWeight: reached
                                ? FontWeight.w700
                                : FontWeight.w500,
                            color: reached ? theme.colorScheme.onSurface : idle,
                          ),
                        ),
                      ),
                      if (current) ...<Widget>[
                        const SizedBox(width: AppSpacing.sm),
                        const TagChip(label: 'Now'),
                      ],
                    ],
                  ),
                  // SPEC-12 A: the real time this stage was reached, if known.
                  if (reached && stage.at != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Text(
                        formatStageStamp(stage.at!),
                        key: ValueKey<String>('stage-at-${stage.key}'),
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Node extends StatelessWidget {
  const _Node({
    required this.reached,
    required this.current,
    required this.position,
  });

  final bool reached;
  final bool current;
  final int position;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Color active = theme.colorScheme.primary;
    final Color idle = theme.colorScheme.outline;

    return Container(
      width: 32,
      height: 32,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        // A soft halo marks the stage the order is at right now.
        color: current ? active.withValues(alpha: 0.12) : Colors.transparent,
      ),
      alignment: Alignment.center,
      child: Container(
        width: 24,
        height: 24,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: reached ? active : theme.colorScheme.surface,
          border: Border.all(color: reached ? active : idle, width: 1.5),
        ),
        alignment: Alignment.center,
        child: reached
            ? Icon(AppIcons.check, size: 13, color: theme.colorScheme.onPrimary)
            : Text(
                '$position',
                style: theme.textTheme.labelSmall?.copyWith(
                  color: idle,
                  fontWeight: FontWeight.w700,
                ),
              ),
      ),
    );
  }
}

/// The compact, left-to-right version for the order page: one dot per stage
/// with the server's label under it, and a bar that fills to the last stage
/// reached when the page opens.
class TrackingProgressBar extends StatelessWidget {
  const TrackingProgressBar({
    super.key,
    required this.stages,
    this.dimmed = false,
  });

  final List<TrackingStage> stages;
  final bool dimmed;

  static const double _dot = 14;

  /// Width of the longest usual label at normal text size.
  static const double _labelRoom = 66;

  @override
  Widget build(BuildContext context) {
    if (stages.isEmpty) return const SizedBox.shrink();
    final ThemeData theme = Theme.of(context);
    final int last = dimmed ? -1 : lastCompletedStage(stages);
    final int n = stages.length;
    final double target = n <= 1 ? (last >= 0 ? 1 : 0) : (last / (n - 1));
    final bool still = MediaQuery.disableAnimationsOf(context);

    return TweenAnimationBuilder<double>(
      tween: Tween<double>(begin: 0, end: target.clamp(0, 1).toDouble()),
      duration: still ? Duration.zero : AppMotion.slow * 2.5,
      curve: AppMotion.enter,
      builder: (BuildContext context, double progress, _) {
        return LayoutBuilder(
          builder: (BuildContext context, BoxConstraints constraints) {
            final double width = constraints.maxWidth;
            final double slot = width / n;
            final double trackStart = slot / 2;
            final double trackLength = width - slot;
            // All four labels stop growing together where the longest one
            // ("Processing", "Dispatched") would no longer fit its quarter.
            final TextScaler labelScaler = MediaQuery.textScalerOf(context)
                .clamp(maxScaleFactor: math.max(1, slot / _labelRoom));

            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                SizedBox(
                  height: _dot + 8,
                  child: Stack(
                    alignment: Alignment.centerLeft,
                    children: <Widget>[
                      Positioned(
                        left: trackStart,
                        width: trackLength,
                        child: Container(
                          height: 3,
                          decoration: BoxDecoration(
                            color: theme.dividerColor,
                            borderRadius: BorderRadius.circular(AppRadius.pill),
                          ),
                        ),
                      ),
                      Positioned(
                        left: trackStart,
                        width: trackLength * progress,
                        child: Container(
                          height: 3,
                          decoration: BoxDecoration(
                            color: theme.colorScheme.primary,
                            borderRadius: BorderRadius.circular(AppRadius.pill),
                          ),
                        ),
                      ),
                      for (int i = 0; i < n; i++)
                        Positioned(
                          left: slot * i + slot / 2 - (_dot + 8) / 2,
                          child: _Dot(
                            // A dot lights as the bar reaches it, so the
                            // stages fill in order on the way in.
                            lit:
                                !dimmed &&
                                stages[i].completed &&
                                (n <= 1 || progress >= i / (n - 1) - 0.001),
                            current: !dimmed && stages[i].current,
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                Row(
                  children: <Widget>[
                    for (int i = 0; i < n; i++)
                      Expanded(
                        child: Text(
                          stages[i].label.isEmpty
                              ? 'Stage ${i + 1}'
                              : stages[i].label,
                          textAlign: TextAlign.center,
                          textScaler: labelScaler,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: !dimmed && stages[i].completed
                                ? theme.colorScheme.onSurface
                                : theme.colorScheme.onSurfaceVariant,
                            fontWeight: !dimmed && stages[i].current
                                ? FontWeight.w700
                                : FontWeight.w500,
                          ),
                        ),
                      ),
                  ],
                ),
              ],
            );
          },
        );
      },
    );
  }
}

class _Dot extends StatelessWidget {
  const _Dot({required this.lit, required this.current});

  final bool lit;
  final bool current;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Color active = theme.colorScheme.primary;
    return Container(
      width: TrackingProgressBar._dot + 8,
      height: TrackingProgressBar._dot + 8,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: current && lit
            ? active.withValues(alpha: 0.16)
            : Colors.transparent,
      ),
      child: AnimatedContainer(
        duration: AppMotion.medium,
        width: TrackingProgressBar._dot,
        height: TrackingProgressBar._dot,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: lit ? active : theme.colorScheme.surface,
          border: Border.all(
            color: lit ? active : theme.colorScheme.outline,
            width: 1.5,
          ),
        ),
      ),
    );
  }
}
