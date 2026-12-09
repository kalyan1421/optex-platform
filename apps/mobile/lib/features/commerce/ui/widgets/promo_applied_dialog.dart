import 'package:flutter/material.dart';

import '../../../../core/models/money.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import 'success_mark.dart';

/// The moment a promo code is accepted: a check that draws itself, a small
/// burst, the code and what the server says it saves.
///
/// [savingKes] is the cart's own `discountKes` after the apply — the server's
/// figure, never one worked out here.
Future<void> showPromoAppliedDialog(
  BuildContext context, {
  required String code,
  required num savingKes,
}) => showGeneralDialog<void>(
  context: context,
  barrierDismissible: true,
  barrierLabel: 'Close',
  transitionDuration: AppMotion.medium,
  pageBuilder: (BuildContext context, _, _) =>
      PromoAppliedDialog(code: code, savingKes: savingKes),
  transitionBuilder:
      (
        BuildContext context,
        Animation<double> animation,
        Animation<double> secondary,
        Widget child,
      ) {
        final Animation<double> curved = CurvedAnimation(
          parent: animation,
          curve: AppMotion.emphasized,
          reverseCurve: AppMotion.exit,
        );
        return FadeTransition(
          opacity: animation,
          child: ScaleTransition(
            scale: Tween<double>(begin: 0.9, end: 1).animate(curved),
            child: child,
          ),
        );
      },
);

class PromoAppliedDialog extends StatelessWidget {
  const PromoAppliedDialog({
    super.key,
    required this.code,
    required this.savingKes,
  });

  final String code;
  final num savingKes;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Material(
          key: const Key('promo-applied-dialog'),
          color: theme.colorScheme.surface,
          borderRadius: BorderRadius.circular(AppRadius.xl),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 360),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.lg,
                AppSpacing.xl,
                AppSpacing.lg,
                AppSpacing.lg,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  const SuccessMark(size: 72),
                  const SizedBox(height: AppSpacing.lg),
                  Text(
                    '$code applied',
                    textAlign: TextAlign.center,
                    style: theme.textTheme.titleLarge?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  Text(
                    savingKes > 0
                        ? 'You save ${formatKes(savingKes)} on this order.'
                        : 'The code is on your bag.',
                    textAlign: TextAlign.center,
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.lg),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: () => Navigator.of(context).pop(),
                      child: const Text('Back to my bag'),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
