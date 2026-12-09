import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/models/money.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../catalog/ui/widgets/product_image.dart';
import '../domain/compare_item.dart';
import '../state/compare_providers.dart';
import '../../support/fallback_back.dart';

/// Up to three frames side by side.
///
/// A row per attribute and a column per frame, with the label column pinned on
/// the left. Three columns fit a phone in portrait; the table scrolls
/// horizontally on anything narrower rather than squashing the photos.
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
          ? AppEmptyState(
              title: 'Nothing to compare yet',
              message:
                  'Tap the compare icon on up to $kMaxCompare frames to see '
                  'them side by side.',
              icon: Icons.compare_outlined,
              action: FilledButton(
                onPressed: () => context.go(Routes.shop),
                child: const Text('Browse frames'),
              ),
            )
          : _CompareTable(items: items),
    );
  }
}

class _CompareTable extends ConsumerWidget {
  const _CompareTable({required this.items});

  final List<CompareItem> items;

  static const double _labelWidth = 92;
  static const double _minColumnWidth = 120;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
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
        final double available =
            constraints.maxWidth - _labelWidth - AppSpacing.md * 2;
        final double columnWidth = (available / items.length).clamp(
          _minColumnWidth,
          220,
        );

        Widget cell(Widget child, {Color? color}) => Container(
          width: columnWidth,
          color: color,
          padding: const EdgeInsets.all(AppSpacing.sm),
          child: child,
        );

        Widget label(String text) => Container(
          width: _labelWidth,
          padding: const EdgeInsets.all(AppSpacing.sm),
          child: Text(
            text,
            style: theme.textTheme.labelMedium?.copyWith(
              color: theme.colorScheme.outline,
              fontWeight: FontWeight.w600,
            ),
          ),
        );

        return SingleChildScrollView(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                // Header: photo, name, remove.
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    const SizedBox(width: _labelWidth),
                    for (final CompareItem item in items)
                      cell(_Header(item: item)),
                  ],
                ),
                const Divider(height: AppSpacing.md),
                for (int r = 0; r < rows.length; r++)
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      label(rows[r].$1),
                      for (final CompareItem item in items)
                        cell(
                          Text(
                            rows[r].$2(item),
                            style: _valueStyle(theme, rows[r].$1, item),
                          ),
                          color: r.isEven
                              ? theme.colorScheme.surfaceContainerHighest
                                    .withValues(alpha: 0.4)
                              : null,
                        ),
                    ],
                  ),
                const SizedBox(height: AppSpacing.md),
                Row(
                  children: <Widget>[
                    const SizedBox(width: _labelWidth),
                    for (final CompareItem item in items)
                      cell(
                        OutlinedButton(
                          onPressed: () =>
                              context.push(Routes.productOf(item.slug)),
                          child: const Text('View'),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: AppSpacing.sm),
                Text(
                  'Prices and stock as when you added each frame. '
                  'Open a frame for the latest.',
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.outline,
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  static TextStyle? _valueStyle(ThemeData theme, String row, CompareItem item) {
    final TextStyle? base = theme.textTheme.bodyMedium;
    if (row == 'Price') return base?.copyWith(fontWeight: FontWeight.w700);
    if (row == 'Stock') {
      final int? stock = item.availableStock;
      if (stock != null && stock <= 0) {
        return base?.copyWith(color: AppColors.danger);
      }
      if (stock != null) return base?.copyWith(color: AppColors.success);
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
            AspectRatio(
              aspectRatio: 1,
              child: InkWell(
                onTap: () => context.push(Routes.productOf(item.slug)),
                child: ProductImage(url: item.imageUrl),
              ),
            ),
            Positioned(
              top: 0,
              right: 0,
              child: IconButton(
                tooltip: 'Remove ${item.name}',
                visualDensity: VisualDensity.compact,
                icon: const Icon(Icons.close_rounded, size: 18),
                onPressed: () =>
                    ref.read(compareProvider.notifier).remove(item.id),
              ),
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.xs),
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
