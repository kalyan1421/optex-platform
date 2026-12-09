import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../../core/theme/app_spacing.dart';
import '../../ui_kit/phosphor.dart';
import '../state/push_providers.dart';

/// Why we are asking — the copy is specific to the moment, which is the whole
/// point of asking in context rather than at launch.
enum PushPromptReason {
  order(
    'Get delivery updates?',
    "We'll tell you when your order is confirmed, dispatched and on its way.",
  ),
  appointment(
    'Get appointment reminders?',
    "We'll remind you the day before and an hour before your eye test.",
  );

  const PushPromptReason(this.title, this.body);

  final String title;
  final String body;
}

const String _askedKey = 'push_in_context_prompt_shown_v1';

/// Offers push once, after the customer's first order or booking.
///
/// Our own sheet comes first and the system dialog only if they say yes, so a
/// "not now" does not burn the one-shot iOS prompt. Shown at most once per
/// install (whichever moment comes first), and never when push is
/// unavailable, already on, or blocked in system settings. Settings keeps its
/// own button for later.
Future<void> maybeAskForPush(
  BuildContext context,
  WidgetRef ref,
  PushPromptReason reason,
) async {
  try {
    final PushState state = await ref.read(pushControllerProvider.future);
    if (!state.canPrompt || state.promptedBefore) return;

    final SharedPreferences prefs = await SharedPreferences.getInstance();
    if (prefs.getBool(_askedKey) ?? false) return;
    await prefs.setBool(_askedKey, true);
  } catch (_) {
    return; // Push or preferences unavailable: never block the flow.
  }
  if (!context.mounted) return;

  final bool? yes = await showModalBottomSheet<bool>(
    context: context,
    useRootNavigator: true,
    showDragHandle: true,
    builder: (BuildContext context) {
      final ThemeData theme = Theme.of(context);
      return SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.lg,
            0,
            AppSpacing.lg,
            AppSpacing.lg,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Icon(
                PhosphorIconsLight.bellRinging,
                size: 40,
                color: theme.colorScheme.primary,
              ),
              const SizedBox(height: AppSpacing.md),
              Text(
                reason.title,
                style: theme.textTheme.titleMedium,
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: AppSpacing.sm),
              Text(
                reason.body,
                style: theme.textTheme.bodyMedium,
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: AppSpacing.lg),
              FilledButton(
                onPressed: () => Navigator.of(context).pop(true),
                child: const Text('Turn on notifications'),
              ),
              TextButton(
                onPressed: () => Navigator.of(context).pop(false),
                child: const Text('Not now'),
              ),
            ],
          ),
        ),
      );
    },
  );
  if (yes == true) {
    await ref.read(pushControllerProvider.notifier).enable();
  }
}
