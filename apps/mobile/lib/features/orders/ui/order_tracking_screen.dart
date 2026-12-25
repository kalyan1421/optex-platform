import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/router/routes.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/order_tracking.dart';
import '../state/orders_providers.dart';
import 'widgets/async_view.dart';
import 'widgets/cancellation_panel.dart';
import 'widgets/order_chrome.dart';
import 'widgets/tracking_timeline.dart';

/// Order tracking — `Routes.orderTracking` (`/orders/:id/tracking`).
///
/// The timeline is the API's `stages` array, rendered as-is. The screen holds
/// no status→stage mapping of its own, which is the point: SPEC-11 P0-5 asks
/// for "no client-side status inference", and `apps/web`'s tracking page is the
/// cautionary example — it keeps its own five-stage list and its own
/// `getActiveStageIndex`, both of which have already drifted from the four
/// stages the API actually returns.
class OrderTrackingScreen extends ConsumerWidget {
  const OrderTrackingScreen({super.key, required this.orderId});

  final String orderId;

  Future<void> _refresh(WidgetRef ref) async {
    ref.invalidate(cancellationStatusProvider(orderId));
    ref.invalidate(orderTrackingProvider(orderId));
    try {
      await ref.read(orderTrackingProvider(orderId).future);
    } catch (_) {
      // Swallowed on purpose: the failure is already in the provider's
      // AsyncValue and rendered there. Rethrowing here would only leave
      // RefreshIndicator with an unhandled error.
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<OrderTracking> async = ref.watch(
      orderTrackingProvider(orderId),
    );

    return Scaffold(
      appBar: AppBar(
        title: const Text('Order progress'),
        // Opened cold (a link, or "Track order" after checkout): back goes to
        // their history, not out of the app.
        leading: fallbackBack(context, Routes.orders),
      ),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () => _refresh(ref),
          child: AsyncView<OrderTracking>(
            value: async,
            loading: const _TrackingSkeleton(),
            onRetry: () => ref.invalidate(orderTrackingProvider(orderId)),
            builder: (BuildContext context, OrderTracking tracking) =>
                _Body(tracking: tracking),
          ),
        ),
      ),
    );
  }
}

class _Body extends StatelessWidget {
  const _Body({required this.tracking});

  final OrderTracking tracking;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    // Newest first: the change someone opens this page to find is the last.
    final List<OrderStatusHistoryEntry> history = tracking.history.reversed
        .toList();
    final DateTime? cancelledAt = tracking.cancelledAt;

    final List<Widget> sections = <Widget>[
      OrderPanel(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              tracking.orderNumber.isEmpty
                  ? 'Your order'
                  : 'Order ${tracking.orderNumber}',
              style: theme.textTheme.titleLarge?.copyWith(
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: AppSpacing.sm + AppSpacing.xs),
            StatusStrip(status: tracking.status),
            const SizedBox(height: AppSpacing.sm),
            Align(
              alignment: Alignment.centerLeft,
              child: PaymentStatusChip(paymentStatus: tracking.paymentStatus),
            ),
          ],
        ),
      ),
      if (tracking.cancelled)
        _Banner(
          color: AppColors.danger,
          icon: PhosphorIconsLight.xCircle,
          title: 'This order was cancelled',
          body: <String>[
            if (cancelledAt != null)
              'Cancelled ${formatStageStamp(cancelledAt)}.',
            'There is nothing more to track. If you have a question, '
                'your branch is happy to help.',
          ].join(' '),
        )
      else if (tracking.noStageReached)
        // The API lights no stage until an order reaches `received`. Saying
        // so beats an unexplained row of empty circles — and the wording
        // still comes from the server's own status value.
        _Banner(
          color: AppColors.warning,
          icon: PhosphorIconsLight.hourglassMedium,
          title: 'Not started yet',
          body:
              'This order is at "${humanizeStatus(tracking.status)}". '
              'The steps below light up once we have it in hand.',
        ),
      SectionCard(
        title: 'Progress',
        icon: PhosphorIconsLight.path,
        child: TrackingTimeline(
          stages: tracking.stages,
          dimmed: tracking.cancelled,
        ),
      ),
      if (history.isNotEmpty)
        SectionCard(
          key: const Key('tracking-history'),
          title: 'Every update',
          icon: PhosphorIconsLight.clockCounterClockwise,
          child: Column(
            children: <Widget>[
              for (int i = 0; i < history.length; i++)
                _HistoryRow(entry: history[i], latest: i == 0),
            ],
          ),
        ),
      CancellationPanel(orderId: tracking.orderId),
      OutlinedButton.icon(
        onPressed: () => context.push(Routes.orderDetailOf(tracking.orderId)),
        icon: const Icon(AppIcons.receipt, size: 18),
        label: const Text('View order details'),
      ),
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
          i < 3 ? FadeSlideIn(index: i, child: sections[i]) : sections[i],
        ],
      ],
    );
  }
}

/// One status change from `order_status_history` (migration 0098), as the
/// server recorded it: the status and when.
class _HistoryRow extends StatelessWidget {
  const _HistoryRow({required this.entry, required this.latest});

  final OrderStatusHistoryEntry entry;
  final bool latest;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ({Color color, IconData icon}) style = orderStatusStyle(
      entry.status,
      theme.colorScheme,
    );
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs + 2),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          FirstLineIcon(
            style.icon,
            size: 18,
            style: theme.textTheme.bodyMedium,
            color: latest ? style.color : theme.colorScheme.outline,
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Text(
              orderStatusLine(entry.status),
              style: theme.textTheme.bodyMedium?.copyWith(
                fontWeight: latest ? FontWeight.w700 : FontWeight.w500,
              ),
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          Text(
            formatStageStamp(entry.at),
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
    );
  }
}

class _Banner extends StatelessWidget {
  const _Banner({
    required this.color,
    required this.icon,
    required this.title,
    required this.body,
  });

  final Color color;
  final IconData icon;
  final String title;
  final String body;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.08),
        border: Border.all(color: color.withValues(alpha: 0.28)),
        borderRadius: BorderRadius.circular(AppRadius.lg),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Icon(icon, size: 22, color: color),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  title,
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                    color: color,
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                Text(body, style: theme.textTheme.bodyMedium),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// First-load placeholder: the header card and four timeline rows.
class _TrackingSkeleton extends StatelessWidget {
  const _TrackingSkeleton();

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Loading your order progress',
      liveRegion: true,
      child: Shimmer(
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(AppSpacing.md),
          children: <Widget>[
            const ShimmerBox(height: 120, radius: AppRadius.lg),
            const SizedBox(height: AppSpacing.lg),
            for (int i = 0; i < 4; i++)
              const Padding(
                padding: EdgeInsets.only(bottom: AppSpacing.lg),
                child: Row(
                  children: <Widget>[
                    ShimmerBox(width: 28, height: 28, radius: AppRadius.pill),
                    SizedBox(width: AppSpacing.md),
                    Expanded(child: ShimmerBox(height: 14)),
                    SizedBox(width: AppSpacing.xl),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}
