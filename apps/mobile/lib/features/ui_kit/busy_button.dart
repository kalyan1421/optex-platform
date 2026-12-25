import 'package:flutter/material.dart';

import '../../core/theme/app_spacing.dart';

/// A main button that shows its own progress.
///
/// While [busy] it keeps its full colour and swaps the label for a spinner and
/// [busyLabel] ("Signing in…"), and ignores taps. A plain [FilledButton] turns
/// pale grey as soon as `onPressed` is null, and a white spinner on pale grey
/// cannot be seen: every form in the app looked as if nothing had happened.
class BusyButton extends StatelessWidget {
  const BusyButton({
    super.key,
    required this.label,
    required this.busyLabel,
    required this.busy,
    required this.onPressed,
    this.icon,
    this.backgroundColor,
    this.foregroundColor,
  });

  final String label;
  final String busyLabel;
  final bool busy;

  /// Null greys the button out, as on any other button.
  final VoidCallback? onPressed;

  final IconData? icon;

  /// Both default to the theme's button colours.
  final Color? backgroundColor;
  final Color? foregroundColor;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final Color background = backgroundColor ?? scheme.primary;
    final Color foreground = foregroundColor ?? scheme.onPrimary;
    final Widget? leading = busy
        ? SizedBox.square(
            dimension: 18,
            child: CircularProgressIndicator(strokeWidth: 2, color: foreground),
          )
        : icon == null
        ? null
        : Icon(icon, size: 18);

    return Semantics(
      liveRegion: busy,
      child: FilledButton(
        style: FilledButton.styleFrom(
          backgroundColor: background,
          foregroundColor: foreground,
          disabledBackgroundColor: busy ? background : null,
          disabledForegroundColor: busy ? foreground : null,
        ),
        onPressed: busy ? null : onPressed,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          children: <Widget>[
            if (leading != null) ...<Widget>[
              leading,
              const SizedBox(width: AppSpacing.sm),
            ],
            Flexible(
              child: Text(
                busy ? busyLabel : label,
                textAlign: TextAlign.center,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
