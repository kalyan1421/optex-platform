import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/providers.dart' show OwnValue;
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../state/checkout_providers.dart';

/// A message in the flow of a checkout page.
class CheckoutBanner extends StatelessWidget {
  const CheckoutBanner({
    super.key,
    required this.icon,
    required this.tone,
    required this.message,
    this.action,
  });

  final IconData icon;
  final Color tone;
  final String message;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: tone.withValues(alpha: 0.10),
        border: Border.all(color: tone.withValues(alpha: 0.4)),
        borderRadius: BorderRadius.circular(AppRadius.md),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          FirstLineIcon(
            icon,
            size: 20,
            style: theme.textTheme.bodyMedium,
            color: tone,
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(child: Text(message, style: theme.textTheme.bodyMedium)),
          ?action,
        ],
      ),
    );
  }
}

/// Says which delivery details did not load, with a way to ask again. Without
/// it, a failed read looked like "no saved addresses", "no pickup stations"
/// and a flat delivery fee the server then did not charge.
class DeliveryLoadNotice extends ConsumerWidget {
  const DeliveryLoadNotice({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<Object?> options = ref.watch(deliveryOptionsProvider);
    final AsyncValue<Object?> saved = ref.watch(savedAddressesProvider);
    final bool noOptions = options.hasError && !options.hasValue;
    final bool noAddresses = saved.ownError != null && saved.ownValue == null;
    if (!noOptions && !noAddresses) return const SizedBox.shrink();
    final bool busy =
        (noOptions && options.isLoading) || (noAddresses && saved.isLoading);
    return Padding(
      padding: const EdgeInsets.only(top: AppSpacing.md),
      child: CheckoutBanner(
        key: const Key('delivery-load-notice'),
        icon: AppIcons.warning,
        tone: Theme.of(context).colorScheme.error,
        message: <String>[
          if (noAddresses) 'Your saved addresses did not load.',
          if (noOptions)
            'Delivery prices and pickup stations did not load, so the '
                'delivery fee may differ.',
        ].join(' '),
        action: TextButton(
          onPressed: busy
              ? null
              : () {
                  if (noOptions) ref.invalidate(deliveryOptionsProvider);
                  if (noAddresses) ref.invalidate(savedAddressesProvider);
                },
          child: Text(busy ? 'Loading…' : 'Try again'),
        ),
      ),
    );
  }
}
