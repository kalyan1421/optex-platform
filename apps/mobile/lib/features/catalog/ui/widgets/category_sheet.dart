import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_links.dart';
import '../../catalog_strings.dart';
import '../../domain/category.dart';
import '../../state/catalog_providers.dart';
import 'catalog_sizes.dart';
import 'frame_shape_glyph.dart';
import 'list_controls.dart';

/// Opens the sheet for [category]: who it is for, which shape, or all of it.
/// Each choice opens the category list with that filter already applied.
Future<void> showCategorySheet(BuildContext context, Category category) =>
    showOptexSheet<void>(
      context,
      title: category.name,
      scrollable: true,
      child: _CategorySheetBody(category: category, outer: context),
    );

class _CategorySheetBody extends ConsumerWidget {
  const _CategorySheetBody({required this.category, required this.outer});

  final Category category;

  /// The context the sheet was opened from. Navigation happens there, after
  /// the sheet has closed, so the list lands on the screen underneath rather
  /// than inside the sheet's own route.
  final BuildContext outer;

  void _go(BuildContext sheet, String location) {
    Navigator.of(sheet).pop();
    outer.push(location);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final AsyncValue<CatalogFacets> facets = ref.watch(
      categoryFacetsProvider(category.slug),
    );

    Widget heading(String text) => Padding(
      padding: const EdgeInsets.only(top: AppSpacing.md, bottom: AppSpacing.sm),
      child: Text(
        text,
        style: theme.textTheme.titleSmall?.copyWith(
          fontWeight: FontWeight.w700,
        ),
      ),
    );

    final Widget options = facets.when(
      loading: () => const Padding(
        padding: EdgeInsets.symmetric(vertical: AppSpacing.md),
        child: Shimmer(
          child: Column(
            children: <Widget>[
              ShimmerBox(height: AppSpacing.xl, radius: AppRadius.pill),
              SizedBox(height: AppSpacing.md),
              ShimmerBox(height: CatalogSizes.needTile / 2),
            ],
          ),
        ),
      ),
      // The sheet still works without the options: "See all" below is
      // always there, so a failure here is a note, not a dead end.
      error: (Object error, StackTrace _) => Padding(
        padding: const EdgeInsets.symmetric(vertical: AppSpacing.md),
        child: Row(
          children: <Widget>[
            Expanded(
              child: Text(
                CatalogStrings.sheetFacetsFailed,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ),
            TextButton(
              onPressed: () =>
                  ref.invalidate(categoryFacetsProvider(category.slug)),
              child: const Text(CatalogStrings.retry),
            ),
          ],
        ),
      ),
      data: (CatalogFacets data) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          if (data.genders.isNotEmpty) ...<Widget>[
            heading(CatalogStrings.sheetFor),
            Wrap(
              spacing: AppSpacing.sm,
              runSpacing: AppSpacing.sm,
              children: <Widget>[
                for (final String g in data.genders)
                  PillChip(
                    label: CatalogStrings.facetLabel(g),
                    selected: false,
                    onTap: () => _go(
                      context,
                      categoryLocation(category.slug, gender: g),
                    ),
                  ),
              ],
            ),
          ],
          if (data.shapes.isNotEmpty) ...<Widget>[
            heading(CatalogStrings.sheetShape),
            GridView(
              gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 3,
                mainAxisSpacing: AppSpacing.sm,
                crossAxisSpacing: AppSpacing.sm,
                mainAxisExtent: textBoxHeight(context, fixed: 76, text: 24),
              ),
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              children: <Widget>[
                for (final String s in data.shapes)
                  _ShapeTile(
                    shape: s,
                    onTap: () =>
                        _go(context, categoryLocation(category.slug, shape: s)),
                  ),
              ],
            ),
          ],
        ],
      ),
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        options,
        const SizedBox(height: AppSpacing.lg),
        FilledButton.icon(
          onPressed: () =>
              _go(context, categoryLocation(category.slug, everything: true)),
          icon: const Icon(AppIcons.chevronRight, size: CatalogSizes.discIcon),
          iconAlignment: IconAlignment.end,
          label: Text(CatalogStrings.seeEverything(category.name)),
        ),
      ],
    );
  }
}

class _ShapeTile extends StatelessWidget {
  const _ShapeTile({required this.shape, required this.onTap});

  final String shape;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Semantics(
      button: true,
      label: shape,
      excludeSemantics: true,
      onTap: onTap,
      child: PressScale(
        child: Material(
          color: theme.colorScheme.surfaceContainerLow,
          borderRadius: BorderRadius.circular(AppRadius.md),
          child: InkWell(
            borderRadius: BorderRadius.circular(AppRadius.md),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.sm),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: <Widget>[
                  FrameShapeGlyph(
                    shape: shape,
                    color: theme.colorScheme.primary,
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  Text(
                    shape,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.labelMedium,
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
