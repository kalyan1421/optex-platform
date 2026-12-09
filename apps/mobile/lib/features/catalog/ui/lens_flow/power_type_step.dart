import 'package:flutter/material.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/lens_option.dart';
import 'lens_flow_widgets.dart';

/// Step 1: what kind of lenses — one card per vision type the owner offers,
/// then "Frame only" on its own when it exists.
class PowerTypeStep extends StatelessWidget {
  const PowerTypeStep({
    super.key,
    required this.visions,
    required this.selected,
    required this.onPick,
  });

  /// Active vision options, in the owner's order.
  final List<LensOption> visions;
  final LensOption? selected;
  final ValueChanged<LensOption> onPick;

  @override
  Widget build(BuildContext context) {
    final List<LensOption> lenses = visions
        .where((LensOption o) => !o.isFrameOnly)
        .toList();
    final LensOption? frameOnly = visions
        .where((LensOption o) => o.isFrameOnly)
        .firstOrNull;
    final ThemeData theme = Theme.of(context);

    Widget card(LensOption o, int index) => FadeSlideIn(
      index: index,
      child: Padding(
        padding: const EdgeInsets.only(bottom: AppSpacing.sm),
        child: LensOptionCard(
          key: ValueKey<String>('vision-${o.id}'),
          icon: lensOptionIcon(o),
          title: o.name,
          subtitle: o.description,
          // Only what the data says: a lens type that needs no prescription
          // is worth flagging, since every other one asks for it.
          tag: !o.isFrameOnly && !o.requiresPrescription
              ? 'No prescription needed'
              : null,
          price: o.isFrameOnly ? null : addOnPrice(o.priceKes),
          selected: selected?.id == o.id,
          onTap: () => onPick(o),
        ),
      ),
    );

    return ListView(
      padding: const EdgeInsets.all(AppSpacing.md),
      children: <Widget>[
        const StepIntro(
          title: 'What are your glasses for?',
          message:
              'Choose a lens type. Prices are for a pair of lenses, on top '
              'of the frame.',
        ),
        const SizedBox(height: AppSpacing.md),
        for (int i = 0; i < lenses.length; i++) card(lenses[i], i),
        if (frameOnly != null) ...<Widget>[
          Padding(
            padding: const EdgeInsets.symmetric(vertical: AppSpacing.sm),
            child: Row(
              children: <Widget>[
                const Expanded(child: Divider()),
                Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.sm,
                  ),
                  child: Text(
                    'or',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                ),
                const Expanded(child: Divider()),
              ],
            ),
          ),
          card(frameOnly, lenses.length),
        ],
        if (lenses.isNotEmpty)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: () => _showGuide(context, lenses),
              icon: const Icon(AppIcons.help, size: 18),
              label: const Text('Not sure which to choose?'),
            ),
          ),
      ],
    );
  }

  /// Every lens type's own description side by side, so the customer can
  /// compare them without opening each card.
  void _showGuide(BuildContext context, List<LensOption> lenses) {
    final ThemeData theme = Theme.of(context);
    showOptexSheet<void>(
      context,
      title: 'Lens types',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          for (final LensOption o in lenses)
            Padding(
              padding: const EdgeInsets.only(bottom: AppSpacing.md),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Icon(lensOptionIcon(o), color: theme.colorScheme.primary),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          o.name,
                          style: theme.textTheme.titleSmall?.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        if (o.description != null)
                          Text(
                            o.description!,
                            style: theme.textTheme.bodyMedium?.copyWith(
                              color: theme.colorScheme.onSurfaceVariant,
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          Text(
            'Still unsure? Ask our team at your nearest Optex branch.',
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
    );
  }
}
