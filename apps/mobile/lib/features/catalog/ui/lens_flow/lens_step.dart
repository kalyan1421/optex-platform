import 'package:flutter/material.dart';

import '../../../../core/models/money.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/lens_option.dart';
import 'lens_flow_widgets.dart';

/// Step 2: the chosen lens type, then the coatings to add to it — any number,
/// including none. Each card carries the coating's own description as points
/// and its price on top of the lenses.
class LensStep extends StatelessWidget {
  const LensStep({
    super.key,
    required this.vision,
    required this.coatings,
    required this.selected,
    required this.onToggle,
    required this.onChangeVision,
  });

  final LensOption vision;

  /// Every active coating, in the owner's order.
  final List<LensOption> coatings;
  final List<LensOption> selected;
  final ValueChanged<LensOption> onToggle;
  final VoidCallback onChangeVision;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Set<String> chosen = selected.map((LensOption o) => o.id).toSet();

    return ListView(
      padding: const EdgeInsets.all(AppSpacing.md),
      children: <Widget>[
        const StepIntro(
          title: 'Add to your lenses',
          message:
              'Optional. Pick any coatings that suit how you use your '
              'glasses, or continue without.',
        ),
        const SizedBox(height: AppSpacing.md),
        // The lens type picked in step 1, with a way back to it.
        Container(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            AppSpacing.sm,
            AppSpacing.xs,
            AppSpacing.sm,
          ),
          decoration: BoxDecoration(
            color: theme.colorScheme.surfaceContainerLow,
            borderRadius: BorderRadius.circular(AppRadius.md),
          ),
          child: Row(
            children: <Widget>[
              Icon(lensOptionIcon(vision), color: theme.colorScheme.primary),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      vision.name,
                      style: theme.textTheme.bodyMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      vision.priceKes > 0
                          ? formatKes(vision.priceKes)
                          : 'No extra cost',
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ],
                ),
              ),
              TextButton(
                onPressed: onChangeVision,
                child: const Text('Change'),
              ),
            ],
          ),
        ),
        FlowGroupLabel(
          'Coatings',
          subtitle: chosen.isEmpty
              ? 'None added yet'
              : '${chosen.length} added',
        ),
        for (int i = 0; i < coatings.length; i++)
          FadeSlideIn(
            index: i,
            child: Padding(
              padding: const EdgeInsets.only(bottom: AppSpacing.sm),
              child: LensOptionCard(
                key: ValueKey<String>('coating-${coatings[i].id}'),
                icon: lensOptionIcon(coatings[i]),
                title: coatings[i].name,
                points: coatings[i].descriptionPoints,
                tag: chosen.contains(coatings[i].id) ? 'Added' : null,
                price: addOnPrice(coatings[i].priceKes),
                selected: chosen.contains(coatings[i].id),
                control: CardControl.check,
                onTap: () => onToggle(coatings[i]),
              ),
            ),
          ),
      ],
    );
  }
}
