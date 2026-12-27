import 'package:flutter/material.dart';

import '../../../../core/models/money.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/cart.dart';
import '../../domain/lens_summary.dart';
import 'line_option_chips.dart';
import 'product_thumbnail.dart';
import 'quantity_stepper.dart';
import 'selectable_card.dart';

/// One line in the bag, as a card: the frame, its lenses (tap to change),
/// the power status, the quantity and the line's price.
///
/// The money shown is [CartLine.lineTotalKes] — the server's figure for this
/// line. The "each" price beside it is context, not arithmetic: nothing here
/// multiplies a unit price by a quantity.
class CartLineTile extends StatelessWidget {
  const CartLineTile({
    super.key,
    required this.line,
    required this.onQuantityChanged,
    required this.onRemove,
    this.onChangeLenses,
    this.busy = false,
  });

  final CartLine line;
  final ValueChanged<int> onQuantityChanged;
  final VoidCallback onRemove;

  /// Opens the lens chooser for this line. Null hides the lens row's chevron.
  final VoidCallback? onChangeLenses;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final num? unit = line.unitPriceKes;
    final LensSummary? lens = line.lens;
    final String? power = lens?.powerStatus;

    return OutlineCard(
      key: Key('bag-line-${line.id}'),
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.xs,
        AppSpacing.md,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              ProductThumbnail(imageUrl: line.product.imageUrl, size: 76),
              const SizedBox(width: AppSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    if (line.product.brand != null &&
                        line.product.brand!.isNotEmpty)
                      Text(
                        line.product.brand!.toUpperCase(),
                        style: theme.textTheme.labelSmall?.copyWith(
                          color: scheme.onSurfaceVariant,
                          letterSpacing: 0.6,
                        ),
                      ),
                    Text(
                      line.product.name,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (unit != null && line.quantity > 1)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(
                          '${formatKes(unit)} each',
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: scheme.onSurfaceVariant,
                          ),
                        ),
                      ),
                    if (power != null || (lens?.unavailable ?? false))
                      Padding(
                        padding: const EdgeInsets.only(top: AppSpacing.xs),
                        child: Wrap(
                          spacing: AppSpacing.xs,
                          runSpacing: AppSpacing.xs,
                          children: <Widget>[
                            if (power != null)
                              StatusChip(
                                key: Key('power-status-${line.id}'),
                                label: power,
                                icon: AppIcons.prescription,
                                color: lens!.prescriptionOnFile
                                    ? AppColors.success.tone(context)
                                    : scheme.primary,
                              ),
                            if (lens?.unavailable ?? false)
                              StatusChip(
                                label: 'Lens no longer available',
                                icon: AppIcons.warning,
                                color: scheme.error,
                              ),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
              IconButton(
                key: Key('remove-line-${line.id}'),
                onPressed: busy ? null : onRemove,
                icon: const Icon(AppIcons.close, size: 18),
                tooltip: 'Remove ${line.product.name}',
                color: scheme.onSurfaceVariant,
              ),
            ],
          ),
          Padding(
            padding: const EdgeInsets.only(right: AppSpacing.sm),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                const SizedBox(height: AppSpacing.sm),
                _LensRow(
                  key: Key('change-lenses-${line.id}'),
                  lens: lens,
                  onTap: busy ? null : onChangeLenses,
                ),
                LineOptionChips(option: line.option),
                const SizedBox(height: AppSpacing.sm),
                Row(
                  children: <Widget>[
                    QuantityStepper(
                      quantity: line.quantity,
                      busy: busy,
                      onChanged: onQuantityChanged,
                    ),
                    const SizedBox(width: AppSpacing.sm),
                    Expanded(
                      child: Align(
                        alignment: AlignmentDirectional.centerEnd,
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          child: Text(
                            formatKes(line.lineTotalKes),
                            style: theme.textTheme.titleMedium?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// "Lenses · Single vision + Anti-glare (+KSh 3,500)  ›" — the tap target that
/// reopens the lens chooser on this line.
class _LensRow extends StatelessWidget {
  const _LensRow({super.key, required this.lens, required this.onTap});

  final LensSummary? lens;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final LensSummary? l = lens;
    return Material(
      color: scheme.surfaceContainerHighest.withValues(alpha: 0.5),
      borderRadius: BorderRadius.circular(AppRadius.md),
      clipBehavior: Clip.antiAlias,
      child: ButtonInk(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.sm + AppSpacing.xs,
            vertical: AppSpacing.sm,
          ),
          child: Row(
            children: <Widget>[
              Icon(AppIcons.eyeglasses, size: 18, color: scheme.primary),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      'Lenses',
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: scheme.onSurfaceVariant,
                      ),
                    ),
                    Text(
                      l == null ? 'Frame only — add lenses' : l.title,
                      style: theme.textTheme.bodySmall?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
              if (onTap != null)
                Icon(
                  AppIcons.chevronRight,
                  size: 16,
                  color: scheme.onSurfaceVariant,
                ),
            ],
          ),
        ),
      ),
    );
  }
}
