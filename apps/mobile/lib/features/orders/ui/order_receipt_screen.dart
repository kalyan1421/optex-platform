import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:share_plus/share_plus.dart';

import '../../../core/models/money.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/optex_logo.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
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
  if (order.paymentStatus == 'partially_refunded') {
    return 'Paid, partly refunded';
  }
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
        leading: fallbackBack(context, Routes.orderDetailOf(orderId)),
        actions: <Widget>[
          if (order != null)
            Builder(
              builder: (BuildContext ctx) => IconButton(
                key: const Key('receipt-share'),
                tooltip: 'Share receipt',
                icon: const Icon(AppIcons.share),
                onPressed: () => _share(ctx, order),
              ),
            ),
          const SizedBox(width: AppSpacing.xs),
        ],
      ),
      body: SafeArea(
        child: AsyncView<OrderDetail>(
          value: async,
          loading: const _ReceiptSkeleton(),
          onRetry: () => ref.invalidate(orderDetailProvider(orderId)),
          builder: (BuildContext context, OrderDetail order) =>
              _Receipt(order: order),
        ),
      ),
      bottomNavigationBar: order == null
          ? null
          : Builder(
              builder: (BuildContext ctx) => StickyActionBar(
                primary: FilledButton.icon(
                  key: const Key('receipt-share-button'),
                  onPressed: () => _share(ctx, order),
                  icon: const Icon(AppIcons.share, size: 18),
                  label: const Text('Share receipt'),
                ),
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
    final BranchPickup? pickup = order.branchPickup;
    final TextStyle? muted = theme.textTheme.bodySmall?.copyWith(
      color: theme.colorScheme.onSurfaceVariant,
    );
    final String? deliveryNote = order.delivery?.summary;
    final String state = receiptPaymentState(order);
    final Color stateColor = switch (state) {
      'Paid' => AppColors.success.tone(context),
      'Refunded' || 'To be paid on delivery' => AppColors.info.tone(context),
      'Cancelled' || 'Payment failed' => AppColors.danger.tone(context),
      _ => AppColors.warning,
    };

    return ListView(
      key: const Key('order-receipt'),
      padding: const EdgeInsets.all(AppSpacing.md),
      children: <Widget>[
        FadeSlideIn(
          child: OrderPanel(
            padding: const EdgeInsets.all(AppSpacing.lg),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                // Only the logo shares the chip's row: beside the chip, the
                // address had half the card and the email broke mid-word.
                Row(
                  children: <Widget>[
                    const OptexLogo(height: 28),
                    const SizedBox(width: AppSpacing.sm),
                    Expanded(
                      child: Align(
                        alignment: AlignmentDirectional.centerEnd,
                        child: StatusChip(
                          label: state,
                          color: stateColor,
                          icon: state == 'Paid'
                              ? PhosphorIconsLight.sealCheck
                              : PhosphorIconsLight.info,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.sm),
                Text(
                  ReceiptBusiness.name,
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                Text(ReceiptBusiness.address, style: muted),
                Text(ReceiptBusiness.phone, style: muted),
                Text(ReceiptBusiness.email, style: muted),
                const _Rule(),
                Text(
                  'RECEIPT',
                  style: theme.textTheme.labelLarge?.copyWith(
                    fontWeight: FontWeight.w800,
                    letterSpacing: 1.6,
                    color: theme.colorScheme.primary,
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                Text(
                  'Order ${order.orderNumber}',
                  style: theme.textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                Text(formatOrderDateTime(order.createdAt), style: muted),
                const _Rule(),
                if (shipping != null) ...<Widget>[
                  _Label(pickup != null ? 'COLLECTED BY' : 'DELIVER TO'),
                  if (shipping.name != null)
                    Text(
                      shipping.name!,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                  if (shipping.phone != null) Text(shipping.phone!),
                  for (final String line in shipping.addressLines) Text(line),
                  const SizedBox(height: AppSpacing.md),
                ],
                if (deliveryNote != null) ...<Widget>[
                  Text(
                    deliveryNote,
                    key: const Key('receipt-delivery-choice'),
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: AppSpacing.md),
                ],
                const _Label('PAYMENT'),
                Text(paymentMethodLabel(order.paymentMethod)),
                if (order.paymentReference != null)
                  Text('Ref: ${order.paymentReference}', style: muted),
                const _Rule(),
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
                              Text(
                                item.displayName,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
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
                        const SizedBox(width: AppSpacing.sm),
                        Text(formatKes(item.lineTotalKes)),
                      ],
                    ),
                  ),
                const _Rule(),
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
                  label: pickup != null ? 'Collection' : 'Delivery',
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
                if (order.hasRefund)
                  DetailRow(
                    label: 'Refunded',
                    value: formatKes(order.refundedKes),
                    valueColor: AppColors.info.tone(context),
                  ),
                const SizedBox(height: AppSpacing.lg),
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

class _Label extends StatelessWidget {
  const _Label(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: Text(
        text,
        style: theme.textTheme.labelSmall?.copyWith(
          color: theme.colorScheme.onSurfaceVariant,
          fontWeight: FontWeight.w700,
          letterSpacing: 1,
        ),
      ),
    );
  }
}

/// A dashed rule, as on a paper receipt.
class _Rule extends StatelessWidget {
  const _Rule();

  @override
  Widget build(BuildContext context) {
    final Color color = Theme.of(context).dividerColor;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.md),
      child: LayoutBuilder(
        builder: (BuildContext context, BoxConstraints constraints) {
          const double dash = 6;
          final int count = (constraints.maxWidth / (dash * 2)).floor();
          return Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: <Widget>[
              for (int i = 0; i < count; i++)
                SizedBox(
                  width: dash,
                  height: 1,
                  child: ColoredBox(color: color),
                ),
            ],
          );
        },
      ),
    );
  }
}

class _ReceiptSkeleton extends StatelessWidget {
  const _ReceiptSkeleton();

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Loading your receipt',
      liveRegion: true,
      child: const Shimmer(
        child: Padding(
          padding: EdgeInsets.all(AppSpacing.md),
          child: ShimmerBox(height: 520, radius: AppRadius.lg),
        ),
      ),
    );
  }
}
