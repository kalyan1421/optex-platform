import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../catalog/catalog_links.dart';
import '../../../core/models/money.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../engagement/ui/push_prompt.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/checkout_draft.dart';
import '../domain/order.dart';
import '../state/checkout_providers.dart';
import 'widgets/line_option_chips.dart';
import 'widgets/money_summary.dart';
import 'widgets/product_thumbnail.dart';
import 'widgets/selectable_card.dart';
import 'widgets/success_mark.dart';
import 'widgets/test_mode_banner.dart';
import '../../../core/reloading.dart';

/// The end of checkout.
///
/// Two deliberate properties:
///
///   * **The payment screen is not behind it.** Arriving here is a `go`, which
///     rebuilds the stack, and the system back gesture is intercepted and sent
///     home rather than allowed to walk backwards into a finished payment
///     (SPEC-11 P0-4).
///   * **It reads the order from the server**, not from checkout state, so it
///     renders the same whether the customer just paid, followed a push
///     notification, or opened a deep link days later.
class OrderConfirmationScreen extends ConsumerStatefulWidget {
  const OrderConfirmationScreen({super.key, required this.orderId});

  final String orderId;

  @override
  ConsumerState<OrderConfirmationScreen> createState() =>
      _OrderConfirmationScreenState();
}

class _OrderConfirmationScreenState
    extends ConsumerState<OrderConfirmationScreen> {
  String get orderId => widget.orderId;

  @override
  void initState() {
    super.initState();
    // In-context push ask after the first order (once per install). Delayed a
    // beat so the confirmation registers before anything slides over it.
    Future<void>.delayed(const Duration(milliseconds: 1200), () {
      if (mounted) maybeAskForPush(context, ref, PushPromptReason.order);
    });
  }

  @override
  Widget build(BuildContext context) {
    final AsyncValue<Order> orderAsync = ref.watch(
      confirmationOrderProvider(orderId),
    );

    return KeptContent<Order>(
      value: orderAsync,
      subject: orderId,
      builder: _page,
    );
  }

  Widget _page(BuildContext context, Order? order, Object? error) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (bool didPop, Object? result) {
        if (didPop) return;
        context.go(Routes.home);
      },
      child: Scaffold(
        appBar: AppBar(
          automaticallyImplyLeading: false,
          actions: <Widget>[
            IconButton(
              tooltip: 'Close',
              onPressed: () => context.go(Routes.home),
              icon: const Icon(AppIcons.close),
            ),
          ],
        ),
        body: Column(
          children: <Widget>[
            const TestModeBanner(),
            Expanded(
              child: order != null
                  ? _Confirmation(order: order)
                  : error != null
                  ? AppErrorView(
                      error: error,
                      onRetry: () =>
                          ref.invalidate(confirmationOrderProvider(orderId)),
                    )
                  : const _ConfirmationSkeleton(),
            ),
          ],
        ),
        bottomNavigationBar: order == null
            ? null
            : StickyActionBar(
                secondary: OutlinedButton(
                  key: const Key('confirmation-keep-shopping'),
                  onPressed: () => context.go(shopLocation(everything: true)),
                  child: const Text('Keep shopping'),
                ),
                primary: FilledButton(
                  key: const Key('confirmation-track-order'),
                  onPressed: () => context.go(Routes.orderDetailOf(order.id)),
                  child: const Text('Track order'),
                ),
              ),
      ),
    );
  }
}

class _ConfirmationSkeleton extends StatelessWidget {
  const _ConfirmationSkeleton();

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Fetching your order',
    liveRegion: true,
    child: Shimmer(
      child: ListView(
        physics: const NeverScrollableScrollPhysics(),
        padding: const EdgeInsets.all(AppSpacing.md),
        children: const <Widget>[
          Center(child: ShimmerBox(width: 96, height: 96, radius: 48)),
          SizedBox(height: AppSpacing.lg),
          ShimmerCard(height: 56),
          SizedBox(height: AppSpacing.lg),
          ShimmerCard(height: 160),
          SizedBox(height: AppSpacing.lg),
          ShimmerCard(height: 140),
        ],
      ),
    ),
  );
}

class _Confirmation extends ConsumerWidget {
  const _Confirmation({required this.order});

  final Order order;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    int entrance = 0;

    return RefreshIndicator(
      onRefresh: () => pullToRefresh(
        context,
        () => ref.refresh(confirmationOrderProvider(order.id).future),
      ),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.md,
          0,
          AppSpacing.md,
          AppSpacing.xl,
        ),
        children: <Widget>[
          _Header(order: order),
          const SizedBox(height: AppSpacing.lg),
          FadeSlideIn(
            index: entrance++,
            child: _OrderNumber(order: order),
          ),
          if (!order.isCancelled && !order.isRefunded) ...<Widget>[
            const SizedBox(height: AppSpacing.lg),
            FadeSlideIn(
              index: entrance++,
              child: _NextSteps(order: order),
            ),
          ],
          const SizedBox(height: AppSpacing.lg),
          FadeSlideIn(
            index: entrance++,
            child: _Section(
              title: 'Your order',
              child: OutlineCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    for (final OrderLine line in order.lines)
                      Padding(
                        padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            ProductThumbnail(imageUrl: line.imageUrl, size: 48),
                            const SizedBox(width: AppSpacing.sm),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: <Widget>[
                                  Text(
                                    line.displayName,
                                    style: theme.textTheme.bodyMedium?.copyWith(
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                  LineOptionChips(option: line.option),
                                  Text(
                                    '${line.quantity} × '
                                    '${formatKes(line.unitPriceKes)}',
                                    style: theme.textTheme.bodySmall?.copyWith(
                                      color: theme.colorScheme.onSurfaceVariant,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            Text(
                              formatKes(line.lineTotalKes),
                              style: theme.textTheme.bodyMedium,
                            ),
                          ],
                        ),
                      ),
                    const Divider(height: AppSpacing.lg),
                    MoneySummary(rows: order.summaryRows),
                  ],
                ),
              ),
            ),
          ),
          if (order.shipping != null) ...<Widget>[
            const SizedBox(height: AppSpacing.lg),
            FadeSlideIn(
              index: entrance++,
              child: _Section(
                title:
                    order.isPickup || order.delivery == DeliveryOption.station
                    ? 'Collection'
                    : 'Delivery',
                child: OutlineCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        order.shipping!.name,
                        style: theme.textTheme.bodyMedium?.copyWith(
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      Text(
                        // Pickup orders carry the branch name in city and
                        // county too (the web checkout does the same), so
                        // the one line would repeat it. The address line
                        // alone already names the branch.
                        order.isPickup
                            ? order.shipping!.address
                            : order.shipping!.oneLine,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                      Text(
                        order.shipping!.phone,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Paid, placed for cash, waiting, or cancelled — stated plainly, from the
/// order's own fields.
///
/// `payment_status` is read rather than inferred from what the app last saw a
/// payment do: the webhook and the reconciliation cron both credit orders
/// without the app's involvement, so the order row is the only honest source.
/// Only a placed or paid order gets the celebration.
class _Header extends StatelessWidget {
  const _Header({required this.order});

  final Order order;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);

    final (Widget mark, String title, String detail) state = switch (order) {
      final Order o when o.isCancelled => (
        _StaticMark(
          icon: PhosphorIconsLight.xCircle,
          tone: theme.colorScheme.error,
        ),
        'Order cancelled',
        'Order ${o.orderNumber} was cancelled. Talk to us if that looks wrong.',
      ),
      final Order o when o.isRefunded => (
        _StaticMark(
          icon: PhosphorIconsLight.arrowUUpLeft,
          tone: theme.colorScheme.onSurfaceVariant,
        ),
        'Order refunded',
        'The payment for order ${o.orderNumber} was refunded. There is '
            'nothing left to pay.',
      ),
      final Order o when o.owesCash => (
        const SuccessMark(
          key: Key('confirmation-success'),
          burst: SuccessBurst.confetti,
        ),
        'Order placed',
        o.isPickup
            ? 'Pay ${formatKes(o.totalKes)} at the branch when you collect it.'
            : 'Have ${formatKes(o.totalKes)} ready when it reaches you — cash '
                  'or M-Pesa.',
      ),
      final Order o when o.isPaid => (
        const SuccessMark(
          key: Key('confirmation-success'),
          burst: SuccessBurst.confetti,
        ),
        'Thank you — it’s paid',
        'We have received ${formatKes(o.totalKes)} for your order.',
      ),
      final Order o => (
        const _StaticMark(
          icon: PhosphorIconsLight.hourglassMedium,
          tone: AppColors.warning,
        ),
        'Waiting for payment',
        'Your order is placed but not paid yet. If you have just paid, pull '
            'down to refresh — confirmation can take a moment.'
            '${o.expiresAt != null ? ' Unpaid orders are cancelled automatically at ${DateFormat('d MMM, HH:mm').format(o.expiresAt!)}.' : ''}',
      ),
    };

    return Semantics(
      liveRegion: true,
      child: Column(
        children: <Widget>[
          const SizedBox(height: AppSpacing.sm),
          state.$1,
          const SizedBox(height: AppSpacing.lg),
          Text(
            state.$2,
            style: theme.textTheme.headlineSmall?.copyWith(
              fontWeight: FontWeight.w700,
            ),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            state.$3,
            textAlign: TextAlign.center,
            style: theme.textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
    );
  }
}

class _StaticMark extends StatelessWidget {
  const _StaticMark({required this.icon, required this.tone});

  final IconData icon;
  final Color tone;

  @override
  Widget build(BuildContext context) => Container(
    width: 96,
    height: 96,
    decoration: BoxDecoration(
      color: tone.withValues(alpha: 0.12),
      shape: BoxShape.circle,
    ),
    child: Icon(icon, size: 48, color: tone),
  );
}

/// "Order OPX-1001" — tap to copy, for the phone call or the counter.
class _OrderNumber extends StatelessWidget {
  const _OrderNumber({required this.order});

  final Order order;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return OutlineCard(
      key: const Key('confirmation-order-number'),
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm,
      ),
      child: Row(
        children: <Widget>[
          Icon(AppIcons.receipt, color: theme.colorScheme.primary),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  'Order number',
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
                Text(
                  order.orderNumber,
                  style: theme.textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                Text(
                  order.isCashOnDelivery && !order.isPaid
                      ? 'Payment: cash on delivery'
                      : order.isPaid
                      ? 'Paid by '
                            '${PaymentMethodOption.labelForWire(order.paymentMethod)}'
                      : PaymentMethodOption.labelForWire(order.paymentMethod),
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
          IconButton(
            tooltip: 'Copy order number',
            icon: const Icon(PhosphorIconsLight.copy),
            onPressed: () async {
              await Clipboard.setData(ClipboardData(text: order.orderNumber));
              if (!context.mounted) return;
              ScaffoldMessenger.of(context)
                ..clearSnackBars()
                ..showSnackBar(
                  const SnackBar(content: Text('Order number copied.')),
                );
            },
          ),
        ],
      ),
    );
  }
}

/// What happens next, for this order: collection, station or delivery, and
/// whether money is still owed. No dates — the API does not promise one.
class _NextSteps extends StatelessWidget {
  const _NextSteps({required this.order});

  final Order order;

  @override
  Widget build(BuildContext context) {
    final bool owesCash = order.owesCash;
    final bool unpaidOnline =
        !order.isPaid && !order.isRefunded && !order.isCashOnDelivery;
    final bool station = order.delivery == DeliveryOption.station;
    final String? branch = order.pickupBranchName;

    final List<(IconData, String, String)> steps = <(IconData, String, String)>[
      if (unpaidOnline)
        (
          PhosphorIconsLight.hourglassMedium,
          'Finish paying',
          'We start on your order once the payment is confirmed.',
        ),
      (
        AppIcons.eyeglasses,
        'We prepare your order',
        'Our team checks your frame and fits any lenses you chose.',
      ),
      if (order.isPickup) ...<(IconData, String, String)>[
        (
          AppIcons.notifications,
          'We tell you when it is ready',
          'You will get a message as soon as it can be collected.',
        ),
        (
          AppIcons.branches,
          branch == null
              ? 'Collect it at the branch'
              : 'Collect at Optex $branch',
          owesCash
              ? 'Bring your order number and pay '
                    '${formatKes(order.totalKes)} at the counter.'
              : 'Bring your order number.',
        ),
      ] else if (station) ...<(IconData, String, String)>[
        (
          AppIcons.notifications,
          'We tell you when it arrives',
          'You will get a message when it reaches the pickup station.',
        ),
        (
          PhosphorIconsLight.package,
          'Collect it from the station',
          owesCash
              ? 'Pay ${formatKes(order.totalKes)} when you collect it.'
              : 'Bring your order number and your ID.',
        ),
      ] else ...<(IconData, String, String)>[
        (
          AppIcons.delivery,
          'We send it to you',
          'We keep you posted as it moves, right up to your door.',
        ),
        (
          AppIcons.pin,
          'It reaches you',
          owesCash
              ? 'Pay the rider ${formatKes(order.totalKes)} — cash or '
                    'M-Pesa.'
              : 'Someone needs to be there to receive it.',
        ),
      ],
    ];

    return _Section(
      title: 'What happens next',
      child: OutlineCard(
        key: const Key('confirmation-next-steps'),
        child: Column(
          children: <Widget>[
            for (int i = 0; i < steps.length; i++)
              _Step(
                icon: steps[i].$1,
                title: steps[i].$2,
                detail: steps[i].$3,
                last: i == steps.length - 1,
              ),
          ],
        ),
      ),
    );
  }
}

class _Step extends StatelessWidget {
  const _Step({
    required this.icon,
    required this.title,
    required this.detail,
    required this.last,
  });

  final IconData icon;
  final String title;
  final String detail;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    // The 32-point dot and the first line of the title share one centre.
    final double line = lineHeightOf(context, theme.textTheme.titleSmall);
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Column(
            children: <Widget>[
              SizedBox(height: math.max(0, (line - 32) / 2)),
              Container(
                width: 32,
                height: 32,
                decoration: BoxDecoration(
                  color: scheme.primary.withValues(alpha: 0.1),
                  shape: BoxShape.circle,
                ),
                child: Icon(icon, size: 18, color: scheme.primary),
              ),
              if (!last)
                Expanded(
                  child: Container(
                    width: 2,
                    margin: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
                    color: theme.dividerColor,
                  ),
                ),
            ],
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(
                top: math.max(0, (32 - line) / 2),
                bottom: last ? 0 : AppSpacing.md,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    title,
                    style: theme.textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    detail,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: scheme.onSurfaceVariant,
                    ),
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

class _Section extends StatelessWidget {
  const _Section({required this.title, required this.child});

  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text(
          title,
          style: theme.textTheme.titleMedium?.copyWith(
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        child,
      ],
    );
  }
}
