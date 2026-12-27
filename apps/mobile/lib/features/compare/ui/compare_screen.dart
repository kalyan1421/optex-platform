import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../catalog/catalog_links.dart';
import '../../../core/models/money.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../catalog/ui/widgets/product_image.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/compare_item.dart';
import '../state/compare_providers.dart';

/// Up to three frames side by side.
///
/// A card per frame across the top, then a row per attribute with the label
/// column on the left. Three columns fit a phone in portrait; the table
/// scrolls sideways on anything narrower rather than squashing the photos.
class CompareScreen extends ConsumerWidget {
  const CompareScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final List<CompareItem> items = ref.watch(compareProvider);

    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.shop),
        title: const Text('Compare frames'),
        actions: <Widget>[
          if (items.isNotEmpty)
            TextButton(
              onPressed: () => ref.read(compareProvider.notifier).clear(),
              child: const Text('Clear'),
            ),
        ],
      ),
      body: items.isEmpty
          ? AnimatedEmptyState(
              art: EmptyArt.frames,
              title: 'Nothing to compare yet',
              message:
                  'Tap the compare icon on up to $kMaxCompare frames to see '
                  'them side by side.',
              action: FilledButton(
                onPressed: () => context.go(shopLocation(everything: true)),
                child: const Text('Browse frames'),
              ),
            )
          : _CompareTable(items: items),
    );
  }
}

class _CompareTable extends StatelessWidget {
  const _CompareTable({required this.items});

  final List<CompareItem> items;

  static const double _minColumnWidth = 120;
  static const double _maxColumnWidth = 220;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);

    final List<(String, String Function(CompareItem))> rows =
        <(String, String Function(CompareItem))>[
          ('Price', (CompareItem i) => formatKes(i.priceKes)),
          ('Brand', (CompareItem i) => i.brand ?? '—'),
          ('Shape', (CompareItem i) => i.shape ?? '—'),
          ('Material', (CompareItem i) => i.material ?? '—'),
          ('Size', (CompareItem i) => i.size ?? '—'),
          ('Colour', (CompareItem i) => i.colour ?? '—'),
          ('Stock', (CompareItem i) => i.stockLabel),
        ];

    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints constraints) {
        // Room for the longest label, "Material", at the phone's text size.
        final double labelWidth = 24 + 60 * textGrowth(context);
        final double available =
            constraints.maxWidth - labelWidth - AppSpacing.md * 2;
        final double columnWidth = (available / items.length).clamp(
          _minColumnWidth,
          _maxColumnWidth,
        );

        Widget cell(Widget child) => Container(
          width: columnWidth,
          padding: const EdgeInsets.all(AppSpacing.sm),
          child: child,
        );

        Widget label(String text) => Container(
          width: labelWidth,
          padding: const EdgeInsets.all(AppSpacing.sm),
          child: Text(
            text,
            style: theme.textTheme.labelMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
              fontWeight: FontWeight.w600,
            ),
          ),
        );

        return SingleChildScrollView(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    // A card per frame: photo, name, remove.
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        SizedBox(width: labelWidth),
                        for (int i = 0; i < items.length; i++)
                          cell(
                            FadeSlideIn(
                              index: i,
                              child: _Header(item: items[i]),
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    DecoratedBox(
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(AppRadius.md),
                        border: Border.all(color: theme.dividerColor),
                      ),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(AppRadius.md),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            for (int r = 0; r < rows.length; r++)
                              ColoredBox(
                                color: r.isEven
                                    ? theme.colorScheme.surfaceContainerLow
                                    : theme.colorScheme.surface,
                                child: Row(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: <Widget>[
                                    label(rows[r].$1),
                                    for (final CompareItem item in items)
                                      cell(
                                        Text(
                                          rows[r].$2(item),
                                          style: _valueStyle(
                                            theme,
                                            rows[r].$1,
                                            item,
                                          ),
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    Row(
                      children: <Widget>[
                        SizedBox(width: labelWidth),
                        for (final CompareItem item in items)
                          cell(
                            FilledButton.tonal(
                              onPressed: () =>
                                  context.push(Routes.productOf(item.slug)),
                              child: const Text('View'),
                            ),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              // Outside the sideways scroll, so it wraps to the screen.
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  FirstLineIcon(
                    AppIcons.info,
                    size: 16,
                    style: theme.textTheme.bodySmall,
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                  const SizedBox(width: AppSpacing.xs),
                  Expanded(
                    child: Text(
                      'Prices and stock as when you added each frame. '
                      'Open a frame for the latest.',
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        );
      },
    );
  }

  static TextStyle? _valueStyle(ThemeData theme, String row, CompareItem item) {
    final TextStyle? base = theme.textTheme.bodyMedium;
    if (row == 'Price') {
      return base?.copyWith(
        fontWeight: FontWeight.w800,
        color: theme.colorScheme.primary,
      );
    }
    if (row == 'Stock') {
      final int? stock = item.availableStock;
      if (stock != null && stock <= 0) {
        return base?.copyWith(
          color: AppColors.danger.toneFor(theme.brightness),
        );
      }
      if (stock != null) {
        return base?.copyWith(
          color: AppColors.success.toneFor(theme.brightness),
        );
      }
    }
    return base;
  }
}

class _Header extends ConsumerWidget {
  const _Header({required this.item});

  final CompareItem item;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Stack(
          children: <Widget>[
            PressScale(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(AppRadius.md),
                child: ColoredBox(
                  color: theme.colorScheme.surfaceContainerLow,
                  child: AspectRatio(
                    aspectRatio: 1,
                    child: ButtonInk(
                      onTap: () => context.push(Routes.productOf(item.slug)),
                      child: ProductImage(url: item.imageUrl),
                    ),
                  ),
                ),
              ),
            ),
            Positioned(
              top: AppSpacing.xs,
              right: AppSpacing.xs,
              child: IconButton(
                tooltip: 'Remove ${item.name}',
                visualDensity: VisualDensity.compact,
                style: IconButton.styleFrom(
                  backgroundColor: theme.colorScheme.surface.withValues(
                    alpha: 0.94,
                  ),
                ),
                icon: const Icon(AppIcons.close, size: 16),
                onPressed: () =>
                    ref.read(compareProvider.notifier).remove(item.id),
              ),
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.sm),
        Text(
          item.name,
          maxLines: 3,
          overflow: TextOverflow.ellipsis,
          style: theme.textTheme.titleSmall?.copyWith(
            fontWeight: FontWeight.w600,
          ),
        ),
      ],
    );
  }
}
