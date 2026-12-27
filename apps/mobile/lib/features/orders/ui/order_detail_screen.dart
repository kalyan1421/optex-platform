import 'dart:io' show Platform;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/models/money.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/app_messenger.dart';
import '../../legal/legal_links.dart';
import '../../support/fallback_back.dart';
import '../../support/whatsapp.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/order.dart';
import '../domain/order_tracking.dart';
import '../state/orders_providers.dart';
import 'widgets/async_view.dart';
import 'widgets/buy_again_button.dart';
import 'widgets/cancellation_panel.dart';
import 'widgets/order_chrome.dart';
import 'widgets/pending_payment_card.dart';
import 'widgets/tracking_timeline.dart';
import '../../../core/reloading.dart';

/// One order in full — `Routes.orderDetail` (`/orders/:id`).
///
/// Every amount on this screen is the server's own figure. Nothing is summed,
/// re-VAT-ed or re-discounted here (AGENTS.md rule 6): `place_order` is the
/// single authority on what an order cost, and a client that recalculates it
/// will eventually disagree with the receipt.
class OrderDetailScreen extends ConsumerWidget {
  const OrderDetailScreen({super.key, required this.orderId});

  final String orderId;

  Future<void> _refresh(BuildContext context, WidgetRef ref) {
    ref.invalidate(cancellationStatusProvider(orderId));
    ref.invalidate(orderTrackingProvider(orderId));
    return pullToRefresh(
      context,
      () => ref.refresh(orderDetailProvider(orderId).future),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<OrderDetail> async = ref.watch(
      orderDetailProvider(orderId),
    );
    final OrderDetail? loaded = async.value;

    return Scaffold(
      appBar: AppBar(
        title: FitTitle(
          loaded == null || loaded.orderNumber.isEmpty
              ? 'Your order'
              : 'Order ${loaded.orderNumber}',
        ),
        // Cold deep link: back goes to their history, not out of the app.
        leading: fallbackBack(context, Routes.orders),
        actions: <Widget>[
          if (loaded != null)
            IconButton(
              key: const Key('order-detail-receipt'),
              tooltip: 'Receipt',
              onPressed: () => context.push(Routes.orderReceiptOf(orderId)),
              icon: const Icon(AppIcons.receipt),
            ),
          const SizedBox(width: AppSpacing.xs),
        ],
      ),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () => _refresh(context, ref),
          child: AsyncView<OrderDetail>(
            value: async,
            loading: const OrderDetailSkeleton(),
            onRetry: () => ref.invalidate(orderDetailProvider(orderId)),
            builder: (BuildContext context, OrderDetail order) =>
                _Body(order: order),
          ),
        ),
      ),
    );
  }
}

class _Body extends StatelessWidget {
  const _Body({required this.order});

  final OrderDetail order;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final BranchPickup? pickup = order.branchPickup;
    final bool hasNotes = order.notes != null && order.notes!.trim().isNotEmpty;

    final List<Widget> sections = <Widget>[
      _Header(order: order),
      _StatusHero(order: order),
      if (order.canPayNow() || order.owesCash) PendingPaymentCard(order: order),
      SectionCard(
        title: order.items.length == 1
            ? 'Your item'
            : 'Your items (${order.items.length})',
        icon: PhosphorIconsLight.eyeglasses,
        child: order.items.isEmpty
            ? Text(
                'No line items were returned for this order.',
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              )
            : Column(
                children: <Widget>[
                  for (int i = 0; i < order.items.length; i++) ...<Widget>[
                    if (i > 0) const Divider(height: AppSpacing.lg),
                    _ItemRow(item: order.items[i]),
                  ],
                ],
              ),
      ),
      if (pickup != null)
        _PickupCard(pickup: pickup, shipping: order.shipping)
      else if (order.delivery?.isStation ?? false)
        _StationCard(delivery: order.delivery!, shipping: order.shipping)
      else
        SectionCard(
          title: 'Delivery',
          icon: PhosphorIconsLight.truck,
          child: _Delivery(shipping: order.shipping, delivery: order.delivery),
        ),
      _BillCard(order: order),
      SectionCard(
        title: 'Payment',
        icon: PhosphorIconsLight.creditCard,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            DetailRow(
              label: order.paymentStatus == 'pending'
                  ? 'Paying with'
                  : 'Paid with',
              value: paymentMethodLabel(order.paymentMethod),
            ),
            if (order.paymentReference != null)
              DetailRow(label: 'Reference', value: order.paymentReference!),
            const SizedBox(height: AppSpacing.sm),
            Align(
              alignment: Alignment.centerLeft,
              child: PaymentStatusChip(paymentStatus: order.paymentStatus),
            ),
          ],
        ),
      ),
      if (order.hasRefund)
        SectionCard(
          title: 'Refunds',
          icon: PhosphorIconsLight.arrowCounterClockwise,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              DetailRow(
                key: const Key('order-detail-refunded'),
                label: 'Refunded to you',
                value: 'Refunded ${formatKes(order.refundedKes)}',
                valueColor: AppColors.info.tone(context),
                emphasised: true,
              ),
            ],
          ),
        ),
      if (hasNotes)
        SectionCard(
          title: 'Your note',
          icon: PhosphorIconsLight.notepad,
          child: Text(order.notes!.trim(), style: theme.textTheme.bodyMedium),
        ),
      CancellationPanel(orderId: order.id),
      _HelpCard(order: order),
      if (order.items.isNotEmpty) BuyAgainButton(orderId: order.id),
    ];

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.sm,
        AppSpacing.md,
        AppSpacing.xl,
      ),
      children: <Widget>[
        for (int i = 0; i < sections.length; i++) ...<Widget>[
          if (i > 0) const SizedBox(height: AppSpacing.md),
          i < 4 ? FadeSlideIn(index: i, child: sections[i]) : sections[i],
        ],
      ],
    );
  }
}

/// Order number, when it was placed, and the total.
class _Header extends StatelessWidget {
  const _Header({required this.order});

  final OrderDetail order;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final TextStyle? muted = theme.textTheme.bodySmall?.copyWith(
      color: theme.colorScheme.onSurfaceVariant,
    );
    final int units = order.items.fold<int>(
      0,
      (int sum, OrderItem i) => sum + i.quantity,
    );

    final Widget number = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        FitTitle(
          order.orderNumber.isEmpty ? 'Your order' : order.orderNumber,
          style: theme.textTheme.headlineSmall?.copyWith(
            fontWeight: FontWeight.w800,
          ),
        ),
        const SizedBox(height: 2),
        Text('Placed ${formatOrderDateTime(order.createdAt)}', style: muted),
        if (units > 0)
          Text('$units ${units == 1 ? 'item' : 'items'}', style: muted),
      ],
    );
    final TextStyle? totalStyle = theme.textTheme.titleLarge?.copyWith(
      fontWeight: FontWeight.w800,
    );

    // Side by side, large text left the order number a sliver to shrink into.
    if (MediaQuery.textScalerOf(context).scale(10) > 13) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          number,
          const SizedBox(height: AppSpacing.sm),
          Text('Total', style: muted),
          Text(formatKes(order.totalKes), style: totalStyle),
        ],
      );
    }
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Expanded(child: number),
        const SizedBox(width: AppSpacing.sm),
        Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: <Widget>[
            Text('Total', style: muted),
            Text(formatKes(order.totalKes), style: totalStyle),
          ],
        ),
      ],
    );
  }
}

/// The status, a progress bar drawn from the server's stages, and the way
/// into the full history.
class _StatusHero extends ConsumerWidget {
  const _StatusHero({required this.order});

  final OrderDetail order;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final AsyncValue<OrderTracking> tracking = ref.watch(
      orderTrackingProvider(order.id),
    );
    final OrderTracking? data = tracking.value;
    final DateTime? lastUpdate = data == null
        ? null
        : (data.cancelledAt ?? latestStageTime(data.stages));

    final Widget progress;
    if (data != null) {
      progress = data.stages.isEmpty
          ? const SizedBox.shrink()
          : Padding(
              padding: const EdgeInsets.only(top: AppSpacing.md),
              child: TrackingProgressBar(
                key: const Key('order-detail-progress'),
                stages: data.stages,
                dimmed: data.cancelled,
              ),
            );
    } else if (tracking.hasError) {
      // The order itself loaded; only the stage list did not. Say so quietly
      // and leave the full tracking page one tap away.
      progress = Padding(
        padding: const EdgeInsets.only(top: AppSpacing.sm),
        child: Text(
          'We could not load the progress just now.',
          style: theme.textTheme.bodySmall?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
        ),
      );
    } else {
      progress = const Padding(
        padding: EdgeInsets.only(top: AppSpacing.md),
        child: Shimmer(child: ShimmerBox(height: 36, radius: AppRadius.sm)),
      );
    }

    return OrderPanel(
      padding: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                StatusStrip(
                  status: order.status,
                  detail: lastUpdate == null
                      ? null
                      : 'Updated ${formatStageStamp(lastUpdate)}',
                ),
                progress,
              ],
            ),
          ),
          const Divider(height: 1),
          ButtonInk(
            key: const Key('order-detail-track'),
            onTap: () => context.push(Routes.orderTrackingOf(order.id)),
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.md,
                vertical: AppSpacing.sm + AppSpacing.xs,
              ),
              child: Row(
                children: <Widget>[
                  Icon(
                    PhosphorIconsLight.path,
                    size: 20,
                    color: theme.colorScheme.primary,
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Text(
                      'See every update',
                      style: theme.textTheme.bodyMedium?.copyWith(
                        fontWeight: FontWeight.w600,
                        color: theme.colorScheme.primary,
                      ),
                    ),
                  ),
                  Icon(
                    AppIcons.chevronRight,
                    size: 18,
                    color: theme.colorScheme.primary,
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

class _ItemRow extends StatelessWidget {
  const _ItemRow({required this.item});

  final OrderItem item;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final TextStyle? muted = theme.textTheme.bodySmall?.copyWith(
      color: theme.colorScheme.onSurfaceVariant,
    );
    final Map<String, dynamic> lensOption =
        item.lensOption ?? const <String, dynamic>{};
    final String? slug = item.product?.slug;
    final bool canOpen = slug != null && slug.isNotEmpty;

    final Widget row = Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        ProductThumb(
          imageUrl: item.product?.image,
          size: 72,
          badge: item.quantity > 1 ? '×${item.quantity}' : null,
        ),
        const SizedBox(width: AppSpacing.md),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              if (item.product?.brand != null)
                Text(
                  item.product!.brand!.toUpperCase(),
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                    letterSpacing: 0.6,
                  ),
                ),
              Text(
                item.displayName,
                style: theme.textTheme.bodyLarge?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 2),
              // The line total sits under the name, not beside it, so long
              // frame names keep the full width of the card.
              Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      '${item.quantity} × ${formatKes(item.unitPriceKes)}',
                      style: muted,
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Text(
                    formatKes(item.lineTotalKes),
                    style: theme.textTheme.bodyLarge?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ],
              ),
              // The lens choice and price frozen at checkout, as on web.
              if (item.lens != null) ...<Widget>[
                const SizedBox(height: AppSpacing.xs),
                Text(
                  'Lenses: ${item.lens!.title}',
                  key: const Key('order-item-lens'),
                  style: theme.textTheme.bodySmall,
                ),
                if (item.lens!.prescriptionNote != null)
                  Padding(
                    padding: const EdgeInsets.only(top: AppSpacing.xs),
                    child: _PowerStatus(
                      onFile: item.lens!.prescriptionOnFile,
                      label: item.lens!.prescriptionNote!,
                    ),
                  ),
              ],
              if (lensOption.isNotEmpty) ...<Widget>[
                const SizedBox(height: AppSpacing.xs),
                Text(
                  lensOption.entries
                      .map(
                        (MapEntry<String, dynamic> e) =>
                            '${humanizeStatus(e.key)}: ${e.value}',
                      )
                      .join(' · '),
                  style: muted,
                ),
              ],
            ],
          ),
        ),
      ],
    );

    if (!canOpen) return row;
    return ButtonInk(
      borderRadius: BorderRadius.circular(AppRadius.md),
      onTap: () => context.push(Routes.productOf(slug)),
      child: row,
    );
  }
}

/// Whether the lab has the prescription for these lenses yet.
class _PowerStatus extends StatelessWidget {
  const _PowerStatus({required this.onFile, required this.label});

  final bool onFile;
  final String label;

  @override
  Widget build(BuildContext context) {
    final Color tone = onFile
        ? AppColors.success.tone(context)
        : AppColors.warning;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Icon(
          onFile ? PhosphorIconsLight.sealCheck : AppIcons.prescription,
          size: 14,
          color: tone,
        ),
        const SizedBox(width: AppSpacing.xs),
        Flexible(
          child: Text(
            label,
            style: Theme.of(context).textTheme.bodySmall
                ?.copyWith(color: tone, fontWeight: FontWeight.w600),
          ),
        ),
      ],
    );
  }
}

/// The bill, line by line, exactly as the server priced it.
class _BillCard extends StatelessWidget {
  const _BillCard({required this.order});

  final OrderDetail order;

  @override
  Widget build(BuildContext context) {
    final bool paid = const <String>{
      'paid',
      'partially_refunded',
      'refunded',
    }.contains(order.paymentStatus);
    final bool pickup = order.branchPickup != null;

    return SectionCard(
      title: 'Bill details',
      icon: AppIcons.receipt,
      child: Column(
        children: <Widget>[
          DetailRow(label: 'Subtotal', value: formatKes(order.subtotalKes)),
          if (order.discountKes > 0)
            DetailRow(
              label: order.promoCode == null
                  ? 'Discount'
                  : 'Discount (${order.promoCode})',
              value: '-${formatKes(order.discountKes)}',
              valueColor: AppColors.success.tone(context),
            ),
          DetailRow(label: 'VAT', value: formatKes(order.vatKes)),
          DetailRow(
            label: pickup ? 'Collection' : 'Delivery',
            value: order.shippingKes == 0
                ? 'Free'
                : formatKes(order.shippingKes),
            valueColor: order.shippingKes == 0
                ? AppColors.success.tone(context)
                : null,
          ),
          const Divider(height: AppSpacing.lg),
          DetailRow(
            // Cash on delivery and unpaid online orders have not been
            // paid yet; "Total paid" read as if they had.
            label: paid ? 'Total paid' : 'Total',
            value: formatKes(order.totalKes),
            emphasised: true,
          ),
        ],
      ),
    );
  }
}

/// Collected at an Optex branch: where, and how to get there.
class _PickupCard extends StatelessWidget {
  const _PickupCard({required this.pickup, this.shipping});

  final BranchPickup pickup;
  final ShippingDetails? shipping;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final String query = <String>[
      'Optex Opticians ${pickup.name}',
      if (pickup.address != null) pickup.address!,
    ].join(', ');

    return SectionCard(
      key: const Key('order-detail-pickup'),
      title: 'Collect from',
      icon: PhosphorIconsLight.storefront,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            'Optex ${pickup.name}',
            style: theme.textTheme.bodyLarge?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
          if (pickup.address != null) ...<Widget>[
            const SizedBox(height: 2),
            Text(pickup.address!, style: theme.textTheme.bodyMedium),
          ],
          const SizedBox(height: AppSpacing.sm),
          Text(
            'Bring your order number when you come to collect.',
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          if (shipping?.name != null || shipping?.phone != null) ...<Widget>[
            const SizedBox(height: AppSpacing.sm),
            MetaLine(
              icon: AppIcons.user,
              text: <String>[
                if (shipping?.name != null) shipping!.name!,
                if (shipping?.phone != null) shipping!.phone!,
              ].join(' · '),
            ),
          ],
          const SizedBox(height: AppSpacing.md),
          OutlinedButton.icon(
            key: const Key('order-detail-directions'),
            onPressed: () => openDirections(query),
            icon: const Icon(AppIcons.directions, size: 18),
            label: const Text('Get directions'),
          ),
        ],
      ),
    );
  }
}

/// A pickup station (SPEC-12 F) rather than a branch.
class _StationCard extends StatelessWidget {
  const _StationCard({required this.delivery, this.shipping});

  final OrderDelivery delivery;
  final ShippingDetails? shipping;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final String query = <String>[
      delivery.stationName!,
      if (delivery.stationAddress != null) delivery.stationAddress!,
    ].join(', ');

    return SectionCard(
      title: 'Pickup station',
      icon: PhosphorIconsLight.mapPin,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            delivery.summary!,
            key: const Key('order-detail-delivery-choice'),
            style: theme.textTheme.bodyMedium?.copyWith(
              fontWeight: FontWeight.w600,
            ),
          ),
          if (shipping?.name != null || shipping?.phone != null) ...<Widget>[
            const SizedBox(height: AppSpacing.sm),
            MetaLine(
              icon: AppIcons.user,
              text: <String>[
                if (shipping?.name != null) shipping!.name!,
                if (shipping?.phone != null) shipping!.phone!,
              ].join(' · '),
            ),
          ],
          const SizedBox(height: AppSpacing.md),
          OutlinedButton.icon(
            onPressed: () => openDirections(query),
            icon: const Icon(AppIcons.directions, size: 18),
            label: const Text('Get directions'),
          ),
        ],
      ),
    );
  }
}

class _Delivery extends StatelessWidget {
  const _Delivery({required this.shipping, this.delivery});

  final ShippingDetails? shipping;
  final OrderDelivery? delivery;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ShippingDetails? details = shipping;

    if (details == null) {
      return Text(
        'No delivery or collection details were recorded for this order. '
        'Please call your branch if you need to check.',
        style: theme.textTheme.bodyMedium?.copyWith(
          color: theme.colorScheme.onSurfaceVariant,
        ),
      );
    }

    final String? summary = delivery?.summary;
    final String? zone = delivery?.zoneName;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        if (summary != null) ...<Widget>[
          TagChip(
            key: const Key('order-detail-delivery-choice'),
            label: summary,
            icon: PhosphorIconsLight.lightning,
          ),
          const SizedBox(height: AppSpacing.sm),
        ],
        if (details.name != null)
          Text(
            details.name!,
            style: theme.textTheme.bodyLarge?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
        for (final String line in details.addressLines) ...<Widget>[
          const SizedBox(height: 2),
          Text(line, style: theme.textTheme.bodyMedium),
        ],
        if (zone != null) ...<Widget>[
          const SizedBox(height: AppSpacing.xs),
          MetaLine(icon: AppIcons.pin, text: 'Delivery zone: $zone'),
        ],
        if (details.phone != null) ...<Widget>[
          const SizedBox(height: AppSpacing.sm),
          MetaLine(icon: AppIcons.phone, text: details.phone!),
        ],
      ],
    );
  }
}

/// WhatsApp (when the shop has set a number), the FAQ, and the contact page.
class _HelpCard extends ConsumerWidget {
  const _HelpCard({required this.order});

  final OrderDetail order;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final String? digits = ref.watch(whatsappNumberProvider).value;
    final String ref0 = order.orderNumber.isEmpty
        ? 'my order'
        : 'order ${order.orderNumber}';

    return OrderPanel(
      padding: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          const Padding(
            padding: EdgeInsets.fromLTRB(
              AppSpacing.md,
              AppSpacing.md,
              AppSpacing.md,
              AppSpacing.xs,
            ),
            child: SectionTitle(
              title: 'Need help with this order?',
              padding: EdgeInsets.zero,
            ),
          ),
          if (digits != null)
            _HelpRow(
              key: const Key('order-help-whatsapp'),
              icon: AppIcons.whatsapp,
              label: 'Chat with us on WhatsApp',
              onTap: () => _launch(
                whatsappUri(
                  digits,
                  text: 'Hello Optex, I need help with $ref0.',
                ),
                "Couldn't open WhatsApp.",
              ),
            ),
          _HelpRow(
            icon: PhosphorIconsLight.question,
            label: 'Questions and answers',
            onTap: () => openWebPage(LegalPage.faq.uri),
          ),
          _HelpRow(
            icon: PhosphorIconsLight.headset,
            label: 'Contact Optex',
            onTap: () => context.push(Routes.contact),
            last: true,
          ),
        ],
      ),
    );
  }

  Future<void> _launch(Uri uri, String failure) async {
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {
      // Fall through to the message below.
    }
    showAppMessage(failure, isError: true);
  }
}

class _HelpRow extends StatelessWidget {
  const _HelpRow({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
    this.last = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return ButtonInk(
      onTap: onTap,
      borderRadius: last
          ? const BorderRadius.vertical(bottom: Radius.circular(AppRadius.lg))
          : null,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: AppSpacing.minTapTarget),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.md,
            vertical: AppSpacing.sm,
          ),
          child: Row(
            children: <Widget>[
              Icon(icon, size: 22, color: theme.colorScheme.onSurface),
              const SizedBox(width: AppSpacing.md),
              Expanded(child: Text(label, style: theme.textTheme.bodyLarge)),
              Icon(
                AppIcons.chevronRight,
                size: 18,
                color: theme.colorScheme.outline,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Opens the phone's maps app on a place search; falls back to the web.
Future<void> openDirections(String query) async {
  final Uri web = Uri.https('www.google.com', '/maps/search/', <String, String>{
    'api': '1',
    'query': query,
  });
  final List<Uri> tries = <Uri>[
    if (!kIsWeb && Platform.isIOS)
      Uri.https('maps.apple.com', '/', <String, String>{'q': query}),
    if (!kIsWeb && Platform.isAndroid)
      Uri(
        scheme: 'geo',
        path: '0,0',
        queryParameters: <String, String>{'q': query},
      ),
    web,
  ];
  for (final Uri uri in tries) {
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {
      // Try the next one.
    }
  }
  showAppMessage("Couldn't open maps.", isError: true);
}

/// The first-load placeholder, shaped like the page.
class OrderDetailSkeleton extends StatelessWidget {
  const OrderDetailSkeleton({super.key});

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    Widget card(Widget child) => Container(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(color: theme.dividerColor),
      ),
      child: child,
    );

    return Semantics(
      label: 'Loading your order',
      liveRegion: true,
      child: Shimmer(
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(AppSpacing.md),
          children: <Widget>[
            const Row(
              children: <Widget>[
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      ShimmerBox(width: 150, height: 22),
                      SizedBox(height: AppSpacing.sm),
                      ShimmerBox(width: 120, height: 12),
                    ],
                  ),
                ),
                ShimmerBox(width: 88, height: 22),
              ],
            ),
            const SizedBox(height: AppSpacing.lg),
            card(
              const Column(
                children: <Widget>[
                  ShimmerBox(height: 44, radius: AppRadius.sm),
                  SizedBox(height: AppSpacing.md),
                  ShimmerBox(height: 28, radius: AppRadius.sm),
                ],
              ),
            ),
            for (int i = 0; i < 2; i++)
              card(
                const Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    ShimmerBox(width: 72, height: 72, radius: AppRadius.md),
                    SizedBox(width: AppSpacing.md),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          ShimmerBox(height: 14),
                          SizedBox(height: AppSpacing.sm),
                          FractionallySizedBox(
                            widthFactor: 0.6,
                            child: ShimmerBox(height: 10),
                          ),
                          SizedBox(height: AppSpacing.sm),
                          FractionallySizedBox(
                            widthFactor: 0.8,
                            child: ShimmerBox(height: 10),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}
