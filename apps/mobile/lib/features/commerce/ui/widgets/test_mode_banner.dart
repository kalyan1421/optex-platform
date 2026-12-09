import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/phosphor.dart';
import '../../domain/payments_config.dart';
import '../../state/payment_providers.dart';

/// Slim "no real money" strip shown on checkout and confirmation whenever the
/// server's payment mode is not `live` (contract C2).
///
/// Renders nothing while the config loads or if it cannot be read — a missing
/// banner is better than a wrong one.
class TestModeBanner extends ConsumerWidget {
  const TestModeBanner({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final PaymentsConfig? config = ref.watch(paymentsConfigProvider).value;
    if (config == null || config.isLive) return const SizedBox.shrink();
    return TestModeStrip(mode: config.mode);
  }
}

/// The strip itself, split out so it can be tested without a provider.
class TestModeStrip extends StatelessWidget {
  const TestModeStrip({super.key, required this.mode});

  final String mode;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Semantics(
      container: true,
      label: 'Test payments. No real money is charged.',
      child: Container(
        key: const Key('test-mode-banner'),
        width: double.infinity,
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.md,
          vertical: AppSpacing.sm,
        ),
        color: AppColors.warning.withValues(alpha: 0.18),
        child: Row(
          children: <Widget>[
            const Icon(
              PhosphorIconsRegular.flask,
              size: 18,
              color: AppColors.warning,
            ),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: Text(
                'Test payments — no real money is charged'
                '${mode == 'mock' ? ' (simulated)' : ''}.',
                style: theme.textTheme.bodySmall?.copyWith(
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
