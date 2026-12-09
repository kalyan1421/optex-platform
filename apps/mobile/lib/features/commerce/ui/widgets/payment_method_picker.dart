import 'package:flutter/material.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/phosphor.dart';
import '../../domain/checkout_draft.dart';
import 'selectable_card.dart';

/// The icon for a payment rail.
IconData paymentMethodIcon(PaymentMethodOption option) => switch (option) {
  PaymentMethodOption.mpesa => PhosphorIconsRegular.deviceMobile,
  PaymentMethodOption.pesapal => PhosphorIconsRegular.creditCard,
  PaymentMethodOption.cod => PhosphorIconsRegular.money,
};

/// Choose a payment rail, as large cards with an icon each.
///
/// [options] is what the server accepts right now (see
/// [PaymentMethodOption.forWireMethods]); defaults to the online rails.
class PaymentMethodPicker extends StatelessWidget {
  const PaymentMethodPicker({
    super.key,
    required this.selected,
    required this.onChanged,
    this.enabled = true,
    this.options = PaymentMethodOption.online,
    this.codDescription,
  });

  final List<PaymentMethodOption> options;

  final PaymentMethodOption selected;
  final ValueChanged<PaymentMethodOption> onChanged;
  final bool enabled;

  /// Cash-on-delivery wording for the delivery choice ("pay at the branch"),
  /// in place of the rider wording, when the caller knows it.
  final String? codDescription;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        for (final PaymentMethodOption option in options) ...<Widget>[
          SelectableCard(
            key: Key('payment-method-${option.wire}'),
            icon: paymentMethodIcon(option),
            title: option.label,
            subtitle:
                option == PaymentMethodOption.cod && codDescription != null
                ? codDescription
                : option.description,
            selected: option == selected,
            onTap: enabled ? () => onChanged(option) : null,
          ),
          const SizedBox(height: AppSpacing.sm),
        ],
      ],
    );
  }
}
