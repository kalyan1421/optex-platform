import 'package:flutter/material.dart';

import '../../core/theme/app_spacing.dart';
import 'app_icons.dart';
import 'text_growth.dart';
import 'ui_tokens.dart';

/// Opens a bottom sheet in the app's one style: rounded top, drag handle,
/// a title row with a close button, then [child].
Future<T?> showOptexSheet<T>(
  BuildContext context, {
  required String title,
  required Widget child,
  bool scrollable = true,
}) => showModalBottomSheet<T>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  showDragHandle: true,
  shape: const RoundedRectangleBorder(
    borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
  ),
  builder: (BuildContext context) =>
      _SheetBody(title: title, scrollable: scrollable, child: child),
);

/// What covers the bottom of a sheet: the keyboard, or else the phone's own
/// navigation bar. `useSafeArea` on a bottom sheet leaves the bottom out, so
/// without this the last button sits under a three-button bar.
double sheetBottomInset(BuildContext context) =>
    MediaQuery.viewInsetsOf(context).bottom +
    MediaQuery.paddingOf(context).bottom;

class _SheetBody extends StatelessWidget {
  const _SheetBody({
    required this.title,
    required this.child,
    required this.scrollable,
  });

  final String title;
  final Widget child;
  final bool scrollable;

  @override
  Widget build(BuildContext context) {
    final Widget body = Padding(
      padding: EdgeInsets.only(
        left: AppSpacing.md,
        right: AppSpacing.md,
        bottom: AppSpacing.md + sheetBottomInset(context),
      ),
      // Already allowed for above; a list inside would add it again.
      child: MediaQuery.removePadding(
        context: context,
        removeBottom: true,
        child: child,
      ),
    );
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            0,
            AppSpacing.xs,
            AppSpacing.sm,
          ),
          child: Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  title,
                  style: Theme.of(context).textTheme.titleMedium
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
              ),
              IconButton(
                tooltip: 'Close',
                icon: const Icon(AppIcons.close),
                onPressed: () => Navigator.of(context).maybePop(),
              ),
            ],
          ),
        ),
        const Divider(height: 1),
        const SizedBox(height: AppSpacing.sm),
        if (scrollable)
          Flexible(child: SingleChildScrollView(child: body))
        else
          body,
      ],
    );
  }
}

/// A two-choice sheet: a quiet way out and a primary way on. Resolves to true
/// when the primary button is pressed.
Future<bool> showChoiceSheet(
  BuildContext context, {
  required String title,
  required String message,
  required String secondaryLabel,
  required String primaryLabel,
  IconData? icon,
}) async {
  final bool? result = await showOptexSheet<bool>(
    context,
    title: title,
    scrollable: false,
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (icon != null) ...<Widget>[
          Icon(icon, size: 40, color: Theme.of(context).colorScheme.primary),
          const SizedBox(height: AppSpacing.md),
        ],
        Text(message, textAlign: TextAlign.center),
        const SizedBox(height: AppSpacing.lg),
        ButtonPair(
          stackEndFirst: true,
          start: OutlinedButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(secondaryLabel),
          ),
          end: FilledButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(primaryLabel),
          ),
        ),
      ],
    ),
  );
  return result ?? false;
}

/// The bar pinned to the bottom of a buying screen: optional summary on the
/// left (a price, a count), then an outlined secondary and a filled primary
/// action. Pass it as `Scaffold.bottomNavigationBar`.
class StickyActionBar extends StatelessWidget {
  const StickyActionBar({
    super.key,
    this.summary,
    this.secondary,
    this.secondaryIsButton = true,
    required this.primary,
  });

  final Widget? summary;
  final Widget? secondary;

  /// False when [secondary] is information the main button acts on, such as
  /// the bag's total: it then stays above that button when the two are stacked.
  final bool secondaryIsButton;
  final Widget primary;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: theme.colorScheme.surface,
        border: Border(top: BorderSide(color: theme.dividerColor)),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            AppSpacing.sm,
            AppSpacing.md,
            AppSpacing.sm,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              if (summary != null) ...<Widget>[
                summary!,
                const SizedBox(height: AppSpacing.sm),
              ],
              if (secondary == null)
                primary
              else
                ButtonPair(
                  start: secondary!,
                  end: primary,
                  stackEndFirst: secondaryIsButton,
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A one-line title that shrinks to fit rather than losing its end. For names
/// that are told apart by their last characters (an order number) and for app
/// bar titles beside several buttons.
class FitTitle extends StatelessWidget {
  const FitTitle(this.text, {super.key, this.style});

  final String text;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) => FittedBox(
    fit: BoxFit.scaleDown,
    alignment: AlignmentDirectional.centerStart,
    child: Text(text, maxLines: 1, style: style),
  );
}

/// Two things side by side with equal widths, or one above the other when half
/// the width is too little for a label such as "Add frame only": a narrow
/// phone, or large text.
class ButtonPair extends StatelessWidget {
  const ButtonPair({
    super.key,
    required this.start,
    required this.end,
    this.stackEndFirst = false,
    this.minWidth = 156,
    this.gap = AppSpacing.md,
  });

  final Widget start;
  final Widget end;

  /// When stacked, put [end] on top: right for a main button, wrong for a
  /// button that acts on what [start] says (a total, then Checkout).
  final bool stackEndFirst;

  /// Width each one needs at normal text size.
  final double minWidth;
  final double gap;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (BuildContext context, BoxConstraints box) {
      if ((box.maxWidth - gap) / 2 < minWidth * textGrowth(context)) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            stackEndFirst ? end : start,
            const SizedBox(height: AppSpacing.sm),
            stackEndFirst ? start : end,
          ],
        );
      }
      return Row(
        children: <Widget>[
          Expanded(child: start),
          SizedBox(width: gap),
          Expanded(child: end),
        ],
      );
    },
  );
}

/// A section heading: bold title, optional small chip beside it, optional
/// trailing action ("See all").
class SectionTitle extends StatelessWidget {
  const SectionTitle({
    super.key,
    required this.title,
    this.chip,
    this.subtitle,
    this.actionLabel,
    this.onAction,
    this.padding = const EdgeInsets.fromLTRB(
      AppSpacing.md,
      AppSpacing.lg,
      AppSpacing.sm,
      AppSpacing.sm,
    ),
  });

  final String title;
  final String? chip;
  final String? subtitle;
  final String? actionLabel;
  final VoidCallback? onAction;

  /// Space around the heading. The default suits a page that runs edge to
  /// edge. Inside a list or card that already has its own side padding pass
  /// [EdgeInsets.zero], or the heading sits 16 points to the right of what it
  /// heads.
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: padding,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: <Widget>[
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Flexible(
                      child: Text(
                        title,
                        style: theme.textTheme.titleLarge?.copyWith(
                          fontWeight: FontWeight.w700,
                          fontSize: 20,
                        ),
                      ),
                    ),
                    if (chip != null) ...<Widget>[
                      const SizedBox(width: AppSpacing.sm),
                      TagChip(label: chip!),
                    ],
                  ],
                ),
                if (subtitle != null)
                  Padding(
                    padding: const EdgeInsets.only(top: AppSpacing.xs),
                    child: Text(
                      subtitle!,
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ),
              ],
            ),
          ),
          if (actionLabel != null && onAction != null)
            TextButton(onPressed: onAction, child: Text(actionLabel!)),
        ],
      ),
    );
  }
}

/// A small rounded label: "Most chosen", "Free", "2 applied".
class TagChip extends StatelessWidget {
  const TagChip({super.key, required this.label, this.color, this.icon});

  final String label;
  final Color? color;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final Color tone = color ?? scheme.primary;
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm,
        vertical: 3,
      ),
      decoration: BoxDecoration(
        color: tone.withValues(alpha: 0.1),
        borderRadius: BorderRadius.circular(AppRadius.pill),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          if (icon != null) ...<Widget>[
            Icon(icon, size: 12, color: tone),
            const SizedBox(width: 3),
          ],
          Text(
            label,
            style: TextStyle(
              color: tone,
              fontSize: 11,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }
}
