import 'dart:async';

import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:permission_handler/permission_handler.dart' as ph;

import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../data/firebase_bootstrap.dart';
import '../data/push_service.dart';
import '../domain/notification_category.dart';
import '../state/push_providers.dart';

/// Notification settings (SPEC-11 P0-10's "per-category opt-out in settings").
///
/// Also where the permission prompt lives, deliberately: this is the only place
/// in the app where the customer has just expressed an interest in being
/// notified, which is what "in context" means. Nothing prompts at cold start.
class SettingsScreen extends ConsumerStatefulWidget {
  const SettingsScreen({super.key});

  @override
  ConsumerState<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends ConsumerState<SettingsScreen> {
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(
      onResume: () => unawaited(
        ref.read(pushControllerProvider.notifier).recheckPermission(),
      ),
    );
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final AsyncValue<PushState> push = ref.watch(pushControllerProvider);

    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.account),
        title: const Text('Notification settings'),
      ),
      body: push.when(
        loading: () => const Shimmer(
          child: Padding(
            padding: EdgeInsets.all(AppSpacing.md),
            child: Column(
              children: <Widget>[
                ShimmerCard(height: 132),
                SizedBox(height: AppSpacing.lg),
                ShimmerCard(height: 220),
              ],
            ),
          ),
        ),
        error: (Object error, StackTrace _) => AppErrorView(
          error: error,
          onRetry: () => ref.invalidate(pushControllerProvider),
        ),
        data: (PushState state) => _SettingsBody(state: state),
      ),
    );
  }
}

class _SettingsBody extends ConsumerWidget {
  const _SettingsBody({required this.state});

  final PushState state;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);

    final List<NotificationCategory> categories = NotificationCategory.values;
    return ListView(
      padding: EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.md + MediaQuery.paddingOf(context).bottom,
      ),
      children: <Widget>[
        FadeSlideIn(child: _StatusCard(state: state)),
        const SizedBox(height: AppSpacing.lg),
        const SectionTitle(
          title: 'What to notify me about',
          padding: EdgeInsets.zero,
        ),
        const SizedBox(height: AppSpacing.sm),
        FadeSlideIn(
          index: 1,
          // A Material, not a coloured box: the rows draw their press ripple on
          // the nearest Material, and a coloured box would hide it.
          child: Material(
            color: theme.colorScheme.surface,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(AppRadius.lg),
              side: BorderSide(color: theme.dividerColor),
            ),
            clipBehavior: Clip.antiAlias,
            child: Column(
              children: <Widget>[
                for (int i = 0; i < categories.length; i++) ...<Widget>[
                  if (i > 0) const Divider(height: 1, indent: AppSpacing.md),
                  SwitchListTile.adaptive(
                    key: ValueKey<String>('setting-${categories[i].wire}'),
                    secondary: Icon(
                      _icon(categories[i]),
                      color: theme.colorScheme.primary,
                    ),
                    title: Text(categories[i].label),
                    subtitle: Text(_describe(categories[i])),
                    value: !state.isMuted(categories[i]),
                    // Switching is meaningful even before permission is
                    // granted: it records the preference the moment push is
                    // turned on.
                    onChanged: (bool enabled) => ref
                        .read(pushControllerProvider.notifier)
                        .setMuted(categories[i], !enabled),
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        Text(
          'These switches apply to push notifications on this device. Your '
          'notification centre keeps every update either way.',
          style: theme.textTheme.bodySmall?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
        ),
        if (!state.available) ...<Widget>[
          const SizedBox(height: AppSpacing.md),
          Padding(
            padding: EdgeInsets.zero,
            child: Text(
              // Honest rather than reassuring: push genuinely does not work in
              // this build, and saying otherwise would send the customer
              // looking for a fault in their phone.
              'Push notifications are not available yet. Your choices are '
              'saved for when they are.',
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.outline,
              ),
            ),
          ),
        ],
      ],
    );
  }

  static IconData _icon(NotificationCategory category) => switch (category) {
    NotificationCategory.order => PhosphorIconsLight.package,
    NotificationCategory.appointment => PhosphorIconsLight.calendarCheck,
    NotificationCategory.offer => PhosphorIconsLight.tag,
  };

  static String _describe(NotificationCategory category) => switch (category) {
    NotificationCategory.order =>
      'Confirmations, dispatch and delivery updates.',
    NotificationCategory.appointment =>
      'Booking confirmations and visit reminders.',
    NotificationCategory.offer => 'Promotions and new arrivals.',
  };
}

/// The top card: whether push is on, and the one action that can change it.
class _StatusCard extends ConsumerStatefulWidget {
  const _StatusCard({required this.state});

  final PushState state;

  @override
  ConsumerState<_StatusCard> createState() => _StatusCardState();
}

class _StatusCardState extends ConsumerState<_StatusCard> {
  bool _requesting = false;

  Future<void> _enable() async {
    setState(() => _requesting = true);
    try {
      final PushPermission result = await ref
          .read(pushControllerProvider.notifier)
          .enable();
      if (!mounted) return;

      final String? message = switch (result) {
        PushPermission.granted || PushPermission.provisional => null,
        PushPermission.denied =>
          'Notifications are off. You can turn them on in system settings.',
        PushPermission.permanentlyDenied =>
          'Notifications are blocked for Optex. Turn them on in your phone '
              'settings to receive updates.',
        PushPermission.notDetermined => 'No change was made.',
        PushPermission.unavailable =>
          'Push is not available in this build yet.',
      };
      if (message != null) {
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(SnackBar(content: Text(message)));
      }
    } finally {
      if (mounted) setState(() => _requesting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final PushState state = widget.state;

    final (IconData icon, String title, String body) = switch (state) {
      final PushState s when !s.available => (
        PhosphorIconsLight.cloudSlash,
        'Push notifications unavailable',
        'Your updates are in the notification centre in the app, and visit '
            'reminders come by SMS.',
      ),
      final PushState s when s.isEnabled => (
        PhosphorIconsLight.bellRinging,
        'Push notifications are on',
        "You'll get order updates and appointment reminders on this device.",
      ),
      final PushState s when s.permission == PushPermission.permanentlyDenied =>
        (
          PhosphorIconsLight.bellSlash,
          'Notifications are blocked',
          'Turn them back on in your phone settings for Optex.',
        ),
      _ => (
        PhosphorIconsLight.bell,
        'Turn on push notifications',
        'Get told when your order ships and before your next appointment.',
      ),
    };

    return DecoratedBox(
      decoration: BoxDecoration(
        color: theme.colorScheme.primary.withValues(alpha: 0.04),
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(
          color: theme.colorScheme.primary.withValues(alpha: 0.18),
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.md),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Row(
              children: <Widget>[
                Container(
                  width: 40,
                  height: 40,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: theme.colorScheme.primary.withValues(alpha: 0.1),
                    shape: BoxShape.circle,
                  ),
                  child: Icon(icon, size: 22, color: theme.colorScheme.primary),
                ),
                const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
                Expanded(
                  child: Text(
                    title,
                    style: theme.textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.sm),
            Text(
              body,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
            if (state.canPrompt) ...<Widget>[
              const SizedBox(height: AppSpacing.md),
              FilledButton(
                onPressed: _requesting ? null : _enable,
                child: _requesting
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text('Turn on notifications'),
              ),
            ],
            if (state.available &&
                state.permission ==
                    PushPermission.permanentlyDenied) ...<Widget>[
              const SizedBox(height: AppSpacing.md),
              FilledButton(
                key: const ValueKey<String>('push-open-settings'),
                onPressed: () => unawaited(ph.openAppSettings()),
                child: const Text('Open phone settings'),
              ),
            ],
            if (kDebugMode &&
                !state.available &&
                FirebaseBootstrap.lastError != null) ...<Widget>[
              const SizedBox(height: AppSpacing.sm),
              Text(
                // Diagnostics, not an apology. Whoever is setting up Firebase
                // for a build wants to see this rather than guess.
                'Reason: ${FirebaseBootstrap.lastError}',
                style: theme.textTheme.labelSmall?.copyWith(
                  color: theme.colorScheme.outline,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
