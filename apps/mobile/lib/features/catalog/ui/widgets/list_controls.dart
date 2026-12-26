import 'package:flutter/material.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_strings.dart';
import '../../domain/product_filters.dart';
import '../../domain/product_view_mode.dart';

/// The bar pinned under a product list: Sort · Filter · View, three equal
/// buttons. Filter carries a badge with the number of filters applied.
class ListActionBar extends StatelessWidget {
  const ListActionBar({
    super.key,
    required this.activeFilters,
    required this.viewMode,
    required this.onSort,
    required this.onFilter,
    required this.onView,
    this.sortEnabled = true,
  });

  final int activeFilters;
  final ProductViewMode viewMode;
  final VoidCallback onSort;
  final VoidCallback onFilter;
  final VoidCallback onView;
  final bool sortEnabled;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    Widget divider() => SizedBox(
      height: AppSpacing.lg,
      child: VerticalDivider(width: 1, color: theme.dividerColor),
    );

    return DecoratedBox(
      decoration: BoxDecoration(
        color: theme.colorScheme.surface,
        border: Border(top: BorderSide(color: theme.dividerColor)),
      ),
      child: SafeArea(
        top: false,
        child: SizedBox(
          height: AppSpacing.minTapTarget + AppSpacing.xs,
          child: Row(
            children: <Widget>[
              Expanded(
                child: _BarButton(
                  icon: AppIcons.sort,
                  label: CatalogStrings.sort,
                  onTap: sortEnabled ? onSort : null,
                ),
              ),
              divider(),
              Expanded(
                child: _BarButton(
                  icon: AppIcons.filter,
                  label: CatalogStrings.filter,
                  semanticsLabel: activeFilters > 0
                      ? CatalogStrings.filtersApplied(activeFilters)
                      : null,
                  badge: activeFilters,
                  onTap: onFilter,
                ),
              ),
              divider(),
              Expanded(
                child: _BarButton(
                  icon: viewMode == ProductViewMode.grid
                      ? AppIcons.viewGrid
                      : AppIcons.viewList,
                  label: CatalogStrings.view,
                  onTap: onView,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _BarButton extends StatelessWidget {
  const _BarButton({
    required this.icon,
    required this.label,
    required this.onTap,
    this.badge = 0,
    this.semanticsLabel,
  });

  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final int badge;
  final String? semanticsLabel;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Color colour = onTap == null
        ? theme.disabledColor
        : theme.colorScheme.onSurface;
    return Semantics(
      button: true,
      label: semanticsLabel ?? label,
      excludeSemantics: true,
      onTap: onTap,
      child: InkWell(
        onTap: onTap,
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: <Widget>[
            Icon(icon, size: 20, color: colour),
            const SizedBox(width: AppSpacing.sm),
            Flexible(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.labelLarge?.copyWith(
                  color: colour,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            AnimatedSwitcher(
              duration: AppMotion.medium,
              switchInCurve: AppMotion.emphasized,
              transitionBuilder: (Widget c, Animation<double> a) =>
                  ScaleTransition(scale: a, child: c),
              child: badge <= 0
                  ? const SizedBox.shrink(key: ValueKey<int>(0))
                  : Container(
                      key: ValueKey<int>(badge),
                      margin: const EdgeInsets.only(left: AppSpacing.xs),
                      constraints: const BoxConstraints(minWidth: 18),
                      height: 18,
                      padding: const EdgeInsets.symmetric(
                        horizontal: AppSpacing.xs,
                      ),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: theme.colorScheme.primary,
                        borderRadius: BorderRadius.circular(AppRadius.pill),
                      ),
                      child: Text(
                        '$badge',
                        style: TextStyle(
                          color: theme.colorScheme.onPrimary,
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          height: 1,
                        ),
                      ),
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A row in a choice sheet: icon, title, optional line, and a radio mark.
class ChoiceRow extends StatelessWidget {
  const ChoiceRow({
    super.key,
    required this.title,
    required this.selected,
    required this.onTap,
    this.subtitle,
    this.icon,
  });

  final String title;
  final String? subtitle;
  final IconData? icon;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Color tone = selected
        ? theme.colorScheme.primary
        : theme.colorScheme.onSurfaceVariant;
    return Semantics(
      inMutuallyExclusiveGroup: true,
      checked: selected,
      child: ButtonInk(
        borderRadius: BorderRadius.circular(AppRadius.md),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.sm,
            vertical: AppSpacing.sm + AppSpacing.xs,
          ),
          child: Row(
            children: <Widget>[
              if (icon != null) ...<Widget>[
                Icon(icon, color: tone),
                const SizedBox(width: AppSpacing.md),
              ],
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      title,
                      style: theme.textTheme.bodyLarge?.copyWith(
                        fontWeight: selected
                            ? FontWeight.w700
                            : FontWeight.w500,
                      ),
                    ),
                    if (subtitle != null)
                      Text(
                        subtitle!,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              AnimatedSwitcher(
                duration: AppMotion.fast,
                child: Icon(
                  selected
                      ? PhosphorIconsFill.radioButton
                      : PhosphorIconsLight.circle,
                  key: ValueKey<bool>(selected),
                  color: tone,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The Sort sheet: the four orders the API supports. Resolves to the choice,
/// or null when dismissed.
Future<ProductSortOption?> showSortSheet(
  BuildContext context, {
  required ProductSortOption current,
}) => showOptexSheet<ProductSortOption>(
  context,
  title: CatalogStrings.sortSheetTitle,
  child: Builder(
    builder: (BuildContext sheet) => Column(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        for (final ProductSortOption option in ProductSortOption.values)
          ChoiceRow(
            title: option.label,
            selected: option == current,
            onTap: () => Navigator.of(sheet).pop(option),
          ),
      ],
    ),
  ),
);

/// The View sheet: grid or list.
Future<ProductViewMode?> showViewSheet(
  BuildContext context, {
  required ProductViewMode current,
}) => showOptexSheet<ProductViewMode>(
  context,
  title: CatalogStrings.viewSheetTitle,
  child: Builder(
    builder: (BuildContext sheet) => Column(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        ChoiceRow(
          icon: AppIcons.viewGrid,
          title: CatalogStrings.viewGrid,
          subtitle: CatalogStrings.viewGridBody,
          selected: current == ProductViewMode.grid,
          onTap: () => Navigator.of(sheet).pop(ProductViewMode.grid),
        ),
        ChoiceRow(
          icon: AppIcons.viewList,
          title: CatalogStrings.viewList,
          subtitle: CatalogStrings.viewListBody,
          selected: current == ProductViewMode.list,
          onTap: () => Navigator.of(sheet).pop(ProductViewMode.list),
        ),
      ],
    ),
  ),
);

/// One quick filter: a facet value the customer can switch on in one tap.
class QuickFilter {
  const QuickFilter({
    required this.label,
    required this.isOn,
    required this.toggle,
  });

  final String label;
  final bool Function(ProductFilters) isOn;
  final ProductFilters Function(ProductFilters) toggle;
}

/// A horizontal row of pill chips above a list. Each chip flips one filter
/// and the list re-queries, same as applying it from the filter page.
class QuickFilterChips extends StatelessWidget {
  const QuickFilterChips({
    super.key,
    required this.filters,
    required this.options,
    required this.onChanged,
  });

  final ProductFilters filters;
  final List<QuickFilter> options;
  final ValueChanged<ProductFilters> onChanged;

  @override
  Widget build(BuildContext context) {
    if (options.isEmpty) return const SizedBox.shrink();
    return SizedBox(
      height: AppSpacing.minTapTarget,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
        itemCount: options.length,
        separatorBuilder: (BuildContext context, int index) =>
            const SizedBox(width: AppSpacing.sm),
        itemBuilder: (BuildContext context, int index) {
          final QuickFilter option = options[index];
          final bool on = option.isOn(filters);
          return Center(
            child: PillChip(
              label: option.label,
              selected: on,
              onTap: () => onChanged(option.toggle(filters)),
            ),
          );
        },
      ),
    );
  }
}

/// A rounded chip that fills with the brand blue when selected.
class PillChip extends StatelessWidget {
  const PillChip({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
    this.icon,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final Color fg = selected ? scheme.onPrimary : scheme.onSurface;
    return Semantics(
      button: true,
      selected: selected,
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          customBorder: const StadiumBorder(),
          onTap: onTap,
          child: AnimatedContainer(
            duration: AppMotion.fast,
            curve: AppMotion.enter,
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.md - AppSpacing.xs,
              vertical: AppSpacing.sm - 2,
            ),
            decoration: ShapeDecoration(
              color: selected ? scheme.primary : scheme.surface,
              shape: StadiumBorder(
                side: BorderSide(
                  color: selected ? scheme.primary : theme.dividerColor,
                ),
              ),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                if (icon != null) ...<Widget>[
                  Icon(icon, size: 16, color: fg),
                  const SizedBox(width: AppSpacing.xs),
                ],
                Text(
                  label,
                  style: theme.textTheme.labelLarge?.copyWith(
                    color: fg,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                if (selected) ...<Widget>[
                  const SizedBox(width: AppSpacing.xs),
                  Icon(AppIcons.close, size: 14, color: fg),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
