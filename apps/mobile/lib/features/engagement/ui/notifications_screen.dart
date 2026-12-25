import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../catalog/catalog_links.dart';
import '../../../core/providers.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/app_notification.dart';
import '../domain/deep_link.dart';
import '../domain/notification_category.dart';
import '../state/connectivity_providers.dart';
import '../state/notifications_providers.dart';
import 'widgets/category_filter_bar.dart';
import 'widgets/notification_tile.dart';
import 'widgets/offline_banner.dart';
import '../../support/open_route.dart';

/// The in-app notification centre (SPEC-11 P0-11), grouped by day.
///
/// Fully backed by `apps/api/src/modules/customer-notifications/`: list with a
/// category filter, mark-one-read, mark-all-read, and tap-to-deep-link. The
/// badge count lives in `unreadCountProvider` so the app bar and this screen
/// agree without either owning the other.
class NotificationsScreen extends ConsumerStatefulWidget {
  const NotificationsScreen({super.key});

  @override
  ConsumerState<NotificationsScreen> createState() =>
      _NotificationsScreenState();
}

class _NotificationsScreenState extends ConsumerState<NotificationsScreen> {
  final ScrollController _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    _scroll.addListener(_onScroll);
    // The list outlives this page, so opening it again looks for news.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      unawaited(ref.read(notificationsFeedProvider.notifier).freshen());
      unawaited(ref.read(unreadCountProvider.notifier).reload());
    });
  }

  @override
  void dispose() {
    _scroll
      ..removeListener(_onScroll)
      ..dispose();
    super.dispose();
  }

  void _onScroll() {
    if (!_scroll.hasClients) return;
    final bool nearBottom =
        _scroll.position.pixels >= _scroll.position.maxScrollExtent - 320;
    if (nearBottom) {
      _loadMore();
    }
  }

  Future<void> _loadMore() async {
    try {
      await ref.read(notificationsFeedProvider.notifier).loadMore();
    } catch (cause, stack) {
      final ApiException error = ApiException.from(cause, stack);
      _toast(error.message);
    }
  }

  void _toast(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  void _open(AppNotification notification) {
    // Marked in the background: the tap opens its page at once, however slow
    // the server is. Skipped while offline — the write cannot succeed, and an
    // optimistic tick that snaps back is a worse answer than leaving the row
    // alone until there is a connection.
    if (notification.isUnread && !ref.read(isOfflineProvider)) {
      unawaited(_markRead(notification.id));
    }

    final String? route = DeepLinks.resolve(notification.link);
    if (route != null) openRoute(context, route);
  }

  Future<void> _markRead(String id) async {
    try {
      await ref.read(notificationsFeedProvider.notifier).markRead(id);
    } catch (cause, stack) {
      final ApiException error = ApiException.from(cause, stack);
      _toast(error.message);
    }
  }

  Future<void> _markAllRead() async {
    try {
      await ref.read(notificationsFeedProvider.notifier).markAllRead();
    } catch (cause, stack) {
      final ApiException error = ApiException.from(cause, stack);
      _toast(error.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final AsyncValue<NotificationFeed> feed = ref.watch(
      notificationsFeedProvider,
    );
    final NotificationCategory? selected = ref.watch(
      notificationFilterProvider,
    );
    final bool offline = ref.watch(isOfflineProvider);
    final bool hasUnread = (ref.watch(unreadCountProvider).ownValue ?? 0) > 0;
    final NotificationFeed? data = feed.ownValue;

    final Widget content;
    if (data != null) {
      content = _buildList(data);
    } else if (feed.ownError != null) {
      content = AppErrorView(
        error: feed.ownError!,
        onRetry: () => ref.read(notificationsFeedProvider.notifier).refresh(),
      );
    } else {
      content = const ShimmerList(
        count: 6,
        semanticLabel: 'Loading your notifications',
      );
    }

    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.account),
        title: const Text('Notifications'),
        actions: <Widget>[
          // Marking everything read is a write, so it is disabled offline
          // with the reason stated below rather than failing on tap. The words
          // go when they would cut the screen's own title.
          if (MediaQuery.sizeOf(context).width < 390 * textGrowth(context))
            IconButton(
              key: const Key('notifications-mark-all'),
              tooltip: 'Mark all read',
              onPressed: (hasUnread && !offline) ? _markAllRead : null,
              icon: const Icon(PhosphorIconsLight.checks),
            )
          else
            TextButton.icon(
              key: const Key('notifications-mark-all'),
              onPressed: (hasUnread && !offline) ? _markAllRead : null,
              icon: const Icon(PhosphorIconsLight.checks, size: 18),
              label: const Text('Mark all read'),
            ),
          IconButton(
            tooltip: 'Notification settings',
            onPressed: () => context.push(Routes.settings),
            icon: const Icon(AppIcons.settings),
          ),
        ],
      ),
      body: Column(
        children: <Widget>[
          CategoryFilterBar(
            selected: selected,
            onSelected: (NotificationCategory? category) =>
                ref.read(notificationFilterProvider.notifier).select(category),
          ),
          if (offline)
            const Padding(
              padding: EdgeInsets.fromLTRB(
                AppSpacing.md,
                0,
                AppSpacing.md,
                AppSpacing.sm,
              ),
              child: OfflineActionNotice(
                message: 'Marking as read needs a connection.',
              ),
            ),
          const Divider(height: 1),
          Expanded(child: content),
        ],
      ),
    );
  }

  Widget _buildList(NotificationFeed feed) {
    if (feed.items.isEmpty) {
      final bool filtered = ref.watch(notificationFilterProvider) != null;
      return RefreshIndicator(
        onRefresh: () => ref.read(notificationsFeedProvider.notifier).refresh(),
        child: LayoutBuilder(
          builder: (BuildContext context, BoxConstraints constraints) =>
              SingleChildScrollView(
                physics: const AlwaysScrollableScrollPhysics(),
                child: ConstrainedBox(
                  constraints: BoxConstraints(minHeight: constraints.maxHeight),
                  child: AnimatedEmptyState(
                    art: EmptyArt.notifications,
                    title: filtered ? 'Nothing in this category' : 'All quiet',
                    message:
                        'Order updates, eye test reminders and offers will '
                        'show up here.',
                    action: filtered
                        ? OutlinedButton(
                            onPressed: () => ref
                                .read(notificationFilterProvider.notifier)
                                .select(null),
                            child: const Text('Show everything'),
                          )
                        : FilledButton.icon(
                            onPressed: () =>
                                context.go(shopLocation(everything: true)),
                            icon: const Icon(AppIcons.eyeglasses),
                            label: const Text('Browse frames'),
                          ),
                  ),
                ),
              ),
        ),
      );
    }

    final List<_Entry> entries = <_Entry>[
      if (feed.servedFromCache) _Cache(feed.cacheAge),
      ..._groupByDay(feed.items, DateTime.now()),
      const _Footer(),
    ];

    return RefreshIndicator(
      onRefresh: () => ref.read(notificationsFeedProvider.notifier).refresh(),
      child: ListView.builder(
        controller: _scroll,
        physics: const AlwaysScrollableScrollPhysics(),
        itemCount: entries.length,
        itemBuilder: (BuildContext context, int index) {
          final Widget child = switch (entries[index]) {
            _Cache(:final Duration? age) => _CacheNotice(age: age),
            _Day(:final String label) => _DayHeader(label: label),
            _Item(:final AppNotification notification, :final bool last) =>
              Column(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  NotificationTile(
                    notification: notification,
                    onTap: () => _open(notification),
                  ),
                  if (!last)
                    const Divider(height: 1, indent: AppSpacing.md + 40),
                ],
              ),
            _Footer() => _ListFooter(feed: feed),
          };
          return index < 8 ? FadeSlideIn(index: index, child: child) : child;
        },
      ),
    );
  }
}

/// One row of the list: the cache notice, a day heading, a notification, or
/// the paging footer.
sealed class _Entry {
  const _Entry();
}

class _Cache extends _Entry {
  const _Cache(this.age);
  final Duration? age;
}

class _Day extends _Entry {
  const _Day(this.label);
  final String label;
}

class _Item extends _Entry {
  const _Item(this.notification, {required this.last});
  final AppNotification notification;

  /// The last notification under its heading: no divider below it.
  final bool last;
}

class _Footer extends _Entry {
  const _Footer();
}

/// "Today", "Yesterday", then the weekday and date. The server sends newest
/// first, so a heading is added each time the local calendar day changes.
List<_Entry> _groupByDay(List<AppNotification> items, DateTime now) {
  final List<_Entry> out = <_Entry>[];
  String? current;
  for (int i = 0; i < items.length; i++) {
    final String label = notificationDayLabel(items[i].createdAt, now);
    if (label != current) {
      out.add(_Day(label));
      current = label;
    }
    final bool last =
        i == items.length - 1 ||
        notificationDayLabel(items[i + 1].createdAt, now) != label;
    out.add(_Item(items[i], last: last));
  }
  return out;
}

/// The heading a notification sits under, in the phone's local time.
String notificationDayLabel(DateTime at, DateTime now) {
  final DateTime local = at.toLocal();
  final DateTime day = DateTime(local.year, local.month, local.day);
  final DateTime today = DateTime(now.year, now.month, now.day);
  final int ago = today.difference(day).inDays;
  if (ago <= 0) return 'Today';
  if (ago == 1) return 'Yesterday';
  if (local.year == now.year) return DateFormat('EEEE d MMMM').format(local);
  return DateFormat('d MMMM y').format(local);
}

class _DayHeader extends StatelessWidget {
  const _DayHeader({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.lg,
        AppSpacing.md,
        AppSpacing.xs,
      ),
      child: Text(
        label,
        style: theme.textTheme.titleSmall?.copyWith(
          fontWeight: FontWeight.w800,
        ),
      ),
    );
  }
}

/// Says plainly that these rows are a saved copy. P0-12 allows serving a cache
/// offline; it does not allow passing it off as live.
class _CacheNotice extends StatelessWidget {
  const _CacheNotice({this.age});

  final Duration? age;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final String suffix = switch (age) {
      null => '',
      final Duration d when d.inMinutes < 1 => ' (just now)',
      final Duration d when d.inHours < 1 => ' (${d.inMinutes}m old)',
      final Duration d when d.inHours < 24 => ' (${d.inHours}h old)',
      final Duration d => ' (${d.inDays}d old)',
    };

    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.md,
        0,
      ),
      child: Row(
        children: <Widget>[
          Icon(
            AppIcons.offline,
            size: 16,
            color: theme.colorScheme.onSurfaceVariant,
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Text(
              'Saved copy$suffix — reconnect to refresh.',
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _ListFooter extends StatelessWidget {
  const _ListFooter({required this.feed});

  final NotificationFeed feed;

  @override
  Widget build(BuildContext context) {
    if (feed.loadingMore) {
      return const Padding(
        padding: EdgeInsets.all(AppSpacing.lg),
        child: Center(
          child: SizedBox(
            width: 20,
            height: 20,
            child: CircularProgressIndicator(strokeWidth: 2),
          ),
        ),
      );
    }

    if (!feed.hasMore) {
      return Padding(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Center(
          child: Text(
            "That's everything",
            style: Theme.of(context).textTheme.labelSmall
                ?.copyWith(color: Theme.of(context).colorScheme.outline),
          ),
        ),
      );
    }

    return const SizedBox(height: AppSpacing.xl);
  }
}
