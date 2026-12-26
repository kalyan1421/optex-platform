import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../catalog/catalog_links.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers.dart' show OwnValue;
import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../engagement/ui/widgets/offline_banner.dart' show SavedCopyNotice;
import '../../ui_kit/ui_kit.dart';
import '../domain/order.dart';
import '../state/orders_providers.dart';
import 'widgets/order_card.dart';
import 'widgets/order_chrome.dart';
import '../../../core/reloading.dart';

/// The Orders tab — `Routes.orders`.
///
/// History grouped under month headings, newest first, paginated and
/// pull-to-refresh. Every state is scrollable so the refresh gesture works
/// even when the list is empty or the first load failed: someone whose
/// connection dropped should be able to pull rather than hunt for a button.
class OrdersScreen extends ConsumerStatefulWidget {
  const OrdersScreen({super.key});

  @override
  ConsumerState<OrdersScreen> createState() => _OrdersScreenState();
}

class _OrdersScreenState extends ConsumerState<OrdersScreen> {
  final ScrollController _scroll = ScrollController();

  /// How close to the bottom the next page starts loading. Roughly two cards,
  /// so the footer spinner is usually gone by the time it would be seen.
  static const double _loadMoreThreshold = 400;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(_maybeLoadMore);
  }

  @override
  void dispose() {
    _scroll.removeListener(_maybeLoadMore);
    _scroll.dispose();
    super.dispose();
  }

  void _maybeLoadMore() {
    if (!_scroll.hasClients) return;
    final ScrollPosition position = _scroll.position;
    if (position.pixels < position.maxScrollExtent - _loadMoreThreshold) return;
    // After a failure the "Try again" under the list asks, not every scroll.
    if (ref.read(ordersFeedProvider).ownValue?.loadMoreError != null) return;
    // The controller itself guards against re-entry and against asking for a
    // page the server does not have, so firing on every scroll tick is safe.
    unawaited(ref.read(ordersFeedProvider.notifier).loadMore());
  }

  Future<void> _refresh() =>
      pullToRefresh(context, ref.read(ordersFeedProvider.notifier).refresh);

  @override
  Widget build(BuildContext context) {
    final AsyncValue<OrdersFeed> feed = ref.watch(ordersFeedProvider);
    final OrdersFeed? data = feed.ownValue;

    final Widget body;
    // Asked again after an order was placed: "none yet" is the old answer.
    final bool updating = feed.isLoading && (data?.isEmpty ?? false);
    if (updating) {
      body = const OrdersSkeleton();
    } else if (data != null && data.isEmpty) {
      body = _Pullable(
        child: AnimatedEmptyState(
          art: EmptyArt.orders,
          title: 'No orders yet',
          message:
              'When you order frames or lenses, you can follow each one '
              'here, from our workshop to your door.',
          action: FilledButton.icon(
            onPressed: () => context.go(shopLocation(everything: true)),
            icon: const Icon(AppIcons.eyeglasses),
            label: const Text('Browse frames'),
          ),
        ),
      );
    } else if (data != null) {
      body = _OrdersList(feed: data, controller: _scroll);
    } else if (feed.ownError != null) {
      body = _Pullable(
        child: AppErrorView(error: feed.ownError!, onRetry: _refresh),
      );
    } else {
      body = const OrdersSkeleton();
    }

    return Scaffold(
      appBar: AppBar(
        // A tab root: the bottom bar is the way out, so no back arrow.
        title: const Text('Your orders'),
        actions: const <Widget>[
          HeaderActions(),
          SizedBox(width: AppSpacing.xs),
        ],
      ),
      body: SafeArea(
        child: RefreshIndicator(onRefresh: _refresh, child: body),
      ),
    );
  }
}

/// Makes a non-scrolling state pullable, so `RefreshIndicator` still fires.
class _Pullable extends StatelessWidget {
  const _Pullable({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (BuildContext context, BoxConstraints constraints) =>
        SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          child: ConstrainedBox(
            constraints: BoxConstraints(minHeight: constraints.maxHeight),
            child: child,
          ),
        ),
  );
}

/// One row of the list: the saved-copy note, a month heading or an order.
sealed class _Entry {
  const _Entry();
}

/// These orders are the phone's saved copy.
class _Saved extends _Entry {
  const _Saved(this.at);

  final DateTime at;
}

class _Heading extends _Entry {
  const _Heading(this.label);
  final String label;
}

class _Order extends _Entry {
  const _Order(this.order);
  final OrderSummary order;
}

/// Groups orders (already newest first, as the API sends them) under a
/// heading for each calendar month they were placed in.
List<_Entry> _group(List<OrderSummary> orders) {
  final List<_Entry> out = <_Entry>[];
  String? current;
  for (final OrderSummary order in orders) {
    final String label = formatOrderMonth(order.createdAt);
    if (label != current) {
      out.add(_Heading(label));
      current = label;
    }
    out.add(_Order(order));
  }
  return out;
}

class _OrdersList extends StatelessWidget {
  const _OrdersList({required this.feed, required this.controller});

  final OrdersFeed feed;
  final ScrollController controller;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final List<_Entry> entries = <_Entry>[
      if (feed.savedAt case final DateTime at) _Saved(at),
      ..._group(feed.orders),
    ];

    return ListView.builder(
      controller: controller,
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        0,
        AppSpacing.md,
        AppSpacing.md,
      ),
      itemCount: entries.length + 1,
      itemBuilder: (BuildContext context, int index) {
        if (index == entries.length) return _Footer(feed: feed);
        final Widget child = switch (entries[index]) {
          _Saved(:final DateTime at) => Padding(
            padding: const EdgeInsets.only(top: AppSpacing.md),
            child: SavedCopyNotice(age: DateTime.now().difference(at)),
          ),
          _Heading(:final String label) => Padding(
            padding: const EdgeInsets.only(
              top: AppSpacing.md,
              bottom: AppSpacing.sm,
            ),
            child: Text(
              label,
              style: theme.textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          _Order(:final OrderSummary order) => Padding(
            padding: const EdgeInsets.only(bottom: AppSpacing.md),
            child: OrderCard(
              order: order,
              onOpen: () => context.push(Routes.orderDetailOf(order.id)),
              onTrack: () => context.push(Routes.orderTrackingOf(order.id)),
            ),
          ),
        };
        // Only the first screenful arrives with motion; rows built later by
        // scrolling simply appear.
        return index < 6 ? FadeSlideIn(index: index, child: child) : child;
      },
    );
  }
}

/// Paging footer: a small in-place spinner, a retry, or the end-of-list line.
class _Footer extends ConsumerWidget {
  const _Footer({required this.feed});

  final OrdersFeed feed;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);

    if (feed.loadMoreError != null) {
      final Object error = feed.loadMoreError!;
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: AppSpacing.md),
        child: Column(
          children: <Widget>[
            Text(
              error is ApiException
                  ? error.message
                  : 'We could not load more of your orders.',
              textAlign: TextAlign.center,
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.error,
              ),
            ),
            const SizedBox(height: AppSpacing.sm),
            OutlinedButton.icon(
              onPressed: () => ref.read(ordersFeedProvider.notifier).loadMore(),
              icon: const Icon(AppIcons.refresh, size: 18),
              label: const Text('Try again'),
            ),
          ],
        ),
      );
    }

    if (feed.isLoadingMore) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: AppSpacing.lg),
        child: Center(
          child: SizedBox(
            width: 22,
            height: 22,
            child: CircularProgressIndicator(strokeWidth: 2.5),
          ),
        ),
      );
    }

    if (feed.hasMore) return const SizedBox(height: AppSpacing.xl);

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.lg),
      child: Center(
        child: Text(
          feed.orders.length == 1
              ? 'That is your only order so far.'
              : 'That is all ${feed.orders.length} of your orders.',
          style: theme.textTheme.bodySmall?.copyWith(
            color: theme.colorScheme.outline,
          ),
        ),
      ),
    );
  }
}

/// The first-load placeholder: a heading and three order-shaped cards.
class OrdersSkeleton extends StatelessWidget {
  const OrdersSkeleton({super.key});

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Semantics(
      label: 'Loading your orders',
      liveRegion: true,
      child: Shimmer(
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(AppSpacing.md),
          children: <Widget>[
            const Align(
              alignment: Alignment.centerLeft,
              child: ShimmerBox(width: 140, height: 18),
            ),
            const SizedBox(height: AppSpacing.md),
            for (int i = 0; i < 3; i++)
              Container(
                margin: const EdgeInsets.only(bottom: AppSpacing.md),
                padding: const EdgeInsets.all(AppSpacing.md),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(AppRadius.lg),
                  border: Border.all(color: theme.dividerColor),
                ),
                child: const Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Row(
                      children: <Widget>[
                        Expanded(
                          child: FractionallySizedBox(
                            alignment: Alignment.centerLeft,
                            widthFactor: 0.6,
                            child: ShimmerBox(height: 14),
                          ),
                        ),
                        ShimmerBox(width: 72, height: 14),
                      ],
                    ),
                    SizedBox(height: AppSpacing.sm),
                    FractionallySizedBox(
                      widthFactor: 0.35,
                      child: ShimmerBox(height: 10),
                    ),
                    SizedBox(height: AppSpacing.md),
                    ShimmerBox(height: 40, radius: AppRadius.sm),
                    SizedBox(height: AppSpacing.md),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        ShimmerBox(width: 64, height: 64, radius: AppRadius.md),
                        SizedBox(width: AppSpacing.md),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              FractionallySizedBox(
                                widthFactor: 0.7,
                                child: ShimmerBox(height: 12),
                              ),
                              SizedBox(height: AppSpacing.sm),
                              FractionallySizedBox(
                                widthFactor: 0.5,
                                child: ShimmerBox(
                                  height: 18,
                                  radius: AppRadius.pill,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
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
