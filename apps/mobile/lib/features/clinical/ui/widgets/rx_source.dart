import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';

/// Where a prescription on file came from.
enum RxSource {
  /// Signed by an Optex optometrist after an eye test.
  issued('Issued by Optex', PhosphorIconsLight.sealCheck),

  /// A photo or PDF the customer sent us.
  uploaded('Uploaded', PhosphorIconsLight.uploadSimple),

  /// Numbers the customer typed in themselves (the eye-health form, or a
  /// record with measurements and no file).
  typedIn('Typed in', PhosphorIconsLight.keyboard);

  const RxSource(this.label, this.icon);

  final String label;
  final IconData icon;
}

/// The small tag on a prescription card that says where it came from.
class RxSourceTag extends StatelessWidget {
  const RxSourceTag({super.key, required this.source});

  final RxSource source;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return TagChip(
      label: source.label,
      icon: source.icon,
      color: switch (source) {
        RxSource.issued => scheme.primary,
        RxSource.uploaded => AppColors.info.tone(context),
        RxSource.typedIn => scheme.onSurfaceVariant,
      },
    );
  }
}

/// The top of every prescription card: the source tag and the status side by
/// side (wrapping on a narrow phone or a large text size), then the title and
/// a line of detail under them at full width.
class RxCardHeader extends StatelessWidget {
  const RxCardHeader({
    super.key,
    required this.source,
    required this.status,
    required this.title,
    this.subtitle,
    this.large = false,
  });

  final RxSource source;
  final Widget status;
  final String title;
  final String? subtitle;

  /// A bigger title, for the detail screen.
  final bool large;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Wrap(
          spacing: AppSpacing.sm,
          runSpacing: AppSpacing.xs + 2,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: <Widget>[
            RxSourceTag(source: source),
            status,
          ],
        ),
        const SizedBox(height: AppSpacing.sm),
        Text(
          title,
          style:
              (large ? theme.textTheme.titleLarge : theme.textTheme.titleMedium)
                  ?.copyWith(fontWeight: FontWeight.w700),
        ),
        if (subtitle != null) ...<Widget>[
          const SizedBox(height: 2),
          Text(
            subtitle!,
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ],
    );
  }
}
