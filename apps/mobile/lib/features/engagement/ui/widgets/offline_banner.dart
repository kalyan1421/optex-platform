import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show SystemUiOverlayStyle;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/providers.dart' show slowServerProvider;
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/phosphor.dart';
import '../../state/connectivity_providers.dart';

/// The persistent, non-blocking offline notice (SPEC-11 P0-12).
///
/// Non-blocking is the whole point: it is a strip, not a dialog, it swallows no
/// taps, and everything underneath stays usable — cached screens still render
/// and navigation still works. What it must *not* do is let the customer think
/// a failed action succeeded, so screens pair it with disabled controls that
/// say why.
///
/// Renders nothing while connectivity is unknown; a banner shown on a guess is
/// worse than one shown a beat late.
class OfflineBanner extends ConsumerWidget {
  const OfflineBanner({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final bool offline = ref.watch(isOfflineProvider);
    if (!offline && ref.watch(slowServerProvider)) {
      return _Strip(
        color: Theme.of(context).brightness == Brightness.dark
            ? AppColors.darkBronze
            : AppColors.brandBlue,
        icon: PhosphorIconsLight.hourglass,
        text: 'This is taking longer than usual. Still trying…',
      );
    }

    // No entry animation: the host removes the child's top inset in the same
    // frame the banner appears, and animating one but not the other makes the
    // whole app judder.
    return offline
        ? const _Strip(
            color: AppColors.warning,
            icon: PhosphorIconsLight.wifiSlash,
            text: "You're offline — showing saved information.",
          )
        : const SizedBox.shrink();
  }
}

class _Strip extends StatelessWidget {
  const _Strip({required this.color, required this.icon, required this.text});

  final Color color;
  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);

    return Semantics(
      container: true,
      liveRegion: true,
      // Material, because this is mounted by `MaterialApp.builder` — above any
      // Scaffold — and Text needs one to resolve its style. The strip runs
      // under the status bar, so the clock and battery turn white with it.
      child: AnnotatedRegion<SystemUiOverlayStyle>(
        value: statusBarIcons(Brightness.light),
        child: Material(
          color: color,
          child: SafeArea(
            bottom: false,
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.md,
                vertical: AppSpacing.sm,
              ),
              child: Row(
                children: <Widget>[
                  Icon(icon, size: 16, color: Colors.white),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Text(
                      text,
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: Colors.white,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// White ([Brightness.light]) or dark status bar icons, and nothing else: the
/// ready-made [SystemUiOverlayStyle.light] also paints Android's bottom bar
/// black.
SystemUiOverlayStyle statusBarIcons(Brightness icons) => SystemUiOverlayStyle(
  statusBarIconBrightness: icons,
  statusBarBrightness: icons == Brightness.light
      ? Brightness.dark
      : Brightness.light,
);

/// A one-line explanation for a control that needs the network.
///
/// P0-12 asks for actions to be "disabled with a reason, not silently failing".
/// Pair it with a disabled button rather than letting the tap produce a
/// timeout the customer has to interpret.
class OfflineActionNotice extends StatelessWidget {
  const OfflineActionNotice({
    super.key,
    this.message = 'Needs a connection. Reconnect to continue.',
  });

  final String message;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Row(
      children: <Widget>[
        Icon(
          PhosphorIconsLight.cloudSlash,
          size: 16,
          color: theme.colorScheme.outline,
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          child: Text(
            message,
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.outline,
            ),
          ),
        ),
      ],
    );
  }
}

/// Says plainly that these rows are a saved copy. P0-12 allows serving a cache
/// offline; it does not allow passing it off as live.
class SavedCopyNotice extends StatelessWidget {
  const SavedCopyNotice({super.key, this.age});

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

    return Row(
      children: <Widget>[
        Icon(
          PhosphorIconsLight.cloudSlash,
          size: 16,
          color: theme.colorScheme.onSurfaceVariant,
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          child: Text(
            'Saved copy$suffix. Pull down to refresh.',
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ),
      ],
    );
  }
}
