import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:share_plus/share_plus.dart';

import '../../../core/models/money.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../domain/order.dart';
import '../state/orders_providers.dart';
import 'widgets/async_view.dart';
import 'widgets/order_chrome.dart';

/// The business block every receipt quotes; same as the storefront's
/// `apps/web/lib/business.js`.
class ReceiptBusiness {
  static const String name = 'Optex Opticians';
  static const String address =
      "Krishna Park, next to Doctor's Park, 3rd Parklands, Nairobi, Kenya";
  static const String phone = '+254 700 897 007';
  static const String email = 'optexopticals@gmail.com';
}

/// Customer-facing payment state, as the web receipt words it.
String receiptPaymentState(OrderDetail order) {
  if (order.paymentStatus == 'paid') return 'Paid';
  if (order.paymentStatus == 'refunded') return 'Refunded';
  if (order.status == 'cancelled') return 'Cancelled';
  if (order.paymentStatus == 'failed') return 'Payment failed';
  if (order.isCashOnDelivery) return 'To be paid on delivery';
  return 'Awaiting payment';
}

/// The receipt as plain text, for the share sheet (mail, WhatsApp, notes).
/// Every figure is the server's own (AGENTS.md rule 6).
String receiptText(OrderDetail order) {
  final StringBuffer b = StringBuffer()
    ..writeln('${ReceiptBusiness.name} — Receipt')
    ..writeln('Order ${order.orderNumber}')
    ..writeln(formatOrderDateTime(order.createdAt))
    ..writeln();
  for (final OrderItem item in order.items) {
    b.writeln(
      '${item.displayName} × ${item.quantity}  ${formatKes(item.lineTotalKes)}',
    );
    if (item.lens != null) b.writeln('  Lenses: ${item.lens!.title}');
  }
  b
    ..writeln()
    ..writeln('Subtotal: ${formatKes(order.subtotalKes)}');
  if (order.discountKes > 0) {
    b.writeln('Discount: -${formatKes(order.discountKes)}');
  }
  b
    ..writeln('VAT (16%): ${formatKes(order.vatKes)}')
    ..writeln(
      'Delivery: ${order.shippingKes > 0 ? formatKes(order.shippingKes) : 'Free'}',
    );
  final String? deliveryNote = order.delivery?.summary;
  if (deliveryNote != null) b.writeln(deliveryNote);
  b
    ..writeln('Total: ${formatKes(order.totalKes)}')
    ..writeln()
    ..writeln(
      'Payment: ${paymentMethodLabel(order.paymentMethod)} · '
      '${receiptPaymentState(order)}',
    );
  if (order.paymentReference != null) {
    b.writeln('Ref: ${order.paymentReference}');
  }
  b
    ..writeln()
    ..write('All amounts in Kenyan Shillings (KES).');
  return b.toString();
}

/// `/orders/:id/receipt` — the app's version of the storefront receipt
/// (SPEC-12 F). A clean, printable layout plus "Share", which sends the
/// receipt as text through the system share sheet.
class OrderReceiptScreen extends ConsumerWidget {
  const OrderReceiptScreen({super.key, required this.orderId});

  final String orderId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<OrderDetail> async = ref.watch(
      orderDetailProvider(orderId),
    );
    final OrderDetail? order = async.value;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Receipt'),
        leading: context.canPop()
            ? null
            : IconButton(
                icon: const Icon(Icons.arrow_back_rounded),
                onPressed: () => context.go(Routes.orderDetailOf(orderId)),
                tooltip: 'Order',
              ),
        actions: <Widget>[
          if (order != null)
            Builder(
              builder: (BuildContext ctx) => IconButton(
                key: const Key('receipt-share'),
                tooltip: 'Share receipt',
                icon: const Icon(Icons.ios_share_rounded),
                onPressed: () => _share(ctx, order),
              ),
            ),
        ],
      ),
      body: SafeArea(
        child: AsyncView<OrderDetail>(
          value: async,
          loadingLabel: 'Loading your receipt…',
          onRetry: () => ref.invalidate(orderDetailProvider(orderId)),
          builder: (BuildContext context, OrderDetail order) =>
              _Receipt(order: order),
        ),
      ),
    );
  }

  Future<void> _share(BuildContext context, OrderDetail order) async {
    final RenderBox? box = context.findRenderObject() as RenderBox?;
    await SharePlus.instance.share(
      ShareParams(
        text: receiptText(order),
        subject: 'Receipt for order ${order.orderNumber}',
        sharePositionOrigin: box == null
            ? null
            : box.localToGlobal(Offset.zero) & box.size,
      ),
    );
  }
}

class _Receipt extends StatelessWidget {
  const _Receipt({required this.order});

  final OrderDetail order;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ShippingDetails? shipping = order.shipping;
    final TextStyle? muted = theme.textTheme.bodySmall?.copyWith(
      color: theme.colorScheme.outline,
    );
    final String? deliveryNote = order.delivery?.summary;

    return ListView(
      key: const Key('order-receipt'),
      padding: const EdgeInsets.all(AppSpacing.md),
      children: <Widget>[
        Card(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  ReceiptBusiness.name,
                  style: theme.textTheme.titleLarge?.copyWith(
                    fontWeight: FontWeight.w800,
                    color: theme.colorScheme.primary,
                  ),
                ),
                Text(ReceiptBusiness.address, style: muted),
                Text(
                  '${ReceiptBusiness.phone} · ${ReceiptBusiness.email}',
                  style: muted,
                ),
                const Divider(height: AppSpacing.lg),
                Text(
                  'RECEIPT',
                  style: theme.textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w800,
                    letterSpacing: 1.2,
                  ),
                ),
                Text('Order ${order.orderNumber}'),
                Text(formatOrderDateTime(order.createdAt), style: muted),
                const Divider(height: AppSpacing.lg),
                if (shipping != null) ...<Widget>[
                  Text('CUSTOMER', style: theme.textTheme.labelSmall),
                  if (shipping.name != null)
                    Text(
                      shipping.name!,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                  if (shipping.phone != null) Text(shipping.phone!),
                  for (final String line in shipping.addressLines) Text(line),
                  const SizedBox(height: AppSpacing.sm),
                ],
                if (deliveryNote != null) ...<Widget>[
                  Text(
                    deliveryNote,
                    key: const Key('receipt-delivery-choice'),
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                ],
                Text('PAYMENT', style: theme.textTheme.labelSmall),
                Text(paymentMethodLabel(order.paymentMethod)),
                Text(
                  receiptPaymentState(order),
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                if (order.paymentReference != null)
                  Text('Ref: ${order.paymentReference}'),
                const Divider(height: AppSpacing.lg),
                for (final OrderItem item in order.items)
                  Padding(
                    padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(item.displayName),
                              Text(
                                '${item.quantity} × '
                                '${formatKes(item.unitPriceKes)}',
                                style: muted,
                              ),
                              if (item.lens != null)
                                Text(
                                  'Lenses: ${item.lens!.title}',
                                  style: muted,
                                ),
                            ],
                          ),
                        ),
                        Text(formatKes(item.lineTotalKes)),
                      ],
                    ),
                  ),
                const Divider(height: AppSpacing.lg),
                DetailRow(
                  label: 'Subtotal',
                  value: formatKes(order.subtotalKes),
                ),
                if (order.discountKes > 0)
                  DetailRow(
                    label: order.promoCode == null
                        ? 'Discount'
                        : 'Discount (${order.promoCode})',
                    value: '-${formatKes(order.discountKes)}',
                  ),
                DetailRow(label: 'VAT (16%)', value: formatKes(order.vatKes)),
                DetailRow(
                  label: 'Delivery',
                  value: order.shippingKes > 0
                      ? formatKes(order.shippingKes)
                      : 'Free',
                ),
                const Divider(height: AppSpacing.lg),
                DetailRow(
                  label: 'Total (KES)',
                  value: formatKes(order.totalKes),
                  emphasised: true,
                ),
                const SizedBox(height: AppSpacing.md),
                Text(
                  'All amounts in Kenyan Shillings (KES). Thank you for '
                  'shopping with ${ReceiptBusiness.name}.',
                  style: muted,
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
