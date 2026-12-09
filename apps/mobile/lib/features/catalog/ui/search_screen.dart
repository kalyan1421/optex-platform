import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:go_router/go_router.dart';

import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../catalog_links.dart';
import '../catalog_strings.dart';
import '../domain/category.dart';
import '../state/catalog_providers.dart';
import '../state/product_list_controller.dart';
import 'widgets/async_section.dart';
import 'widgets/list_controls.dart';
import 'widgets/product_list_view.dart';

/// `/search` — full-text search over active products.
///
/// The input is debounced by [_debounceDelay] before a term is committed.
/// That is the difference between one request per settled phrase and one per
/// keystroke; on the 3G connections SPEC-11 budgets for (search p75 under
/// 800ms) the second would queue requests faster than they return and the
/// results would visibly lag the box.
///
/// Before anything is typed the screen offers the real categories and frame
/// shapes to browse (there is no store of recent searches to show), and a
/// category row can also fill the box with its name. Results are the same
/// product list the shop uses, without Sort and Filter: the search endpoint
/// takes neither.
class SearchScreen extends ConsumerStatefulWidget {
  const SearchScreen({super.key, this.initialQuery});

  /// `/search?q=<term>`, so a link can open results directly.
  final String? initialQuery;

  @override
  ConsumerState<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends ConsumerState<SearchScreen> {
  static const Duration _debounceDelay = Duration(milliseconds: 350);

  late final TextEditingController _input = TextEditingController(
    text: widget.initialQuery?.trim() ?? '',
  );

  Timer? _debounce;

  /// The term actually queried, as opposed to what is currently typed.
  late String _committed = widget.initialQuery?.trim() ?? '';

  @override
  void dispose() {
    _debounce?.cancel();
    _input.dispose();
    super.dispose();
  }

  void _onChanged(String value) {
    _debounce?.cancel();
    _debounce = Timer(_debounceDelay, () {
      if (!mounted) return;
      final String next = value.trim();
      if (next == _committed) return;
      setState(() => _committed = next);
    });
  }

  void _submit(String value) {
    _debounce?.cancel();
    final String next = value.trim();
    if (next == _committed) return;
    setState(() => _committed = next);
  }

  void _clear() {
    _debounce?.cancel();
    _input.clear();
    setState(() => _committed = '');
  }

  /// Puts [term] in the box and searches it straight away.
  void _fill(String term) {
    _input
      ..text = term
      ..selection = TextSelection.collapsed(offset: term.length);
    _submit(term);
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.shop),
        titleSpacing: 0,
        title: Padding(
          padding: const EdgeInsets.only(right: AppSpacing.md),
          child: TextField(
            controller: _input,
            autofocus: widget.initialQuery == null,
            textInputAction: TextInputAction.search,
            // The API rejects anything longer (F-19 capped `q` at 120), so
            // the field stops before the request does.
            maxLength: 120,
            decoration: InputDecoration(
              hintText: CatalogStrings.searchHint,
              counterText: '',
              filled: true,
              fillColor: theme.colorScheme.surfaceContainerLow,
              isDense: true,
              contentPadding: const EdgeInsets.symmetric(
                vertical: AppSpacing.sm + AppSpacing.xs,
              ),
              border: const OutlineInputBorder(
                borderRadius: BorderRadius.all(Radius.circular(AppRadius.pill)),
                borderSide: BorderSide.none,
              ),
              prefixIcon: const Icon(AppIcons.search, size: 20),
              suffixIcon: _input.text.isEmpty
                  ? null
                  : IconButton(
                      onPressed: _clear,
                      icon: const Icon(AppIcons.close, size: 20),
                      tooltip: CatalogStrings.searchClear,
                    ),
            ),
            onChanged: (String value) {
              // Rebuilds for the clear button; the query itself is debounced.
              setState(() {});
              _onChanged(value);
            },
            onSubmitted: _submit,
          ),
        ),
      ),
      body: _committed.isEmpty
          ? _Browse(onFill: _fill)
          : ProductListView(
              // Keyed by the term so a new search is a new list rather than
              // the previous one mutating under the customer.
              key: ValueKey<String>(_committed),
              provider: searchListProvider(ProductListId.search(_committed)),
              storageKey: 'search:$_committed',
              showControls: false,
              emptyTitle: CatalogStrings.searchNoResults(_committed),
              emptyMessage: CatalogStrings.searchNoResultsBody,
              unfilteredEmptyTitle: CatalogStrings.searchNoResults(_committed),
              unfilteredEmptyMessage: CatalogStrings.searchNoResultsBody,
              emptyArt: EmptyArt.search,
            ),
    );
  }
}

/// What an empty search box shows: categories to open (or search by name)
/// and shapes to browse, all from the live catalogue.
class _Browse extends ConsumerWidget {
  const _Browse({required this.onFill});

  final ValueChanged<String> onFill;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final AsyncValue<List<Category>> categories = ref.watch(categoriesProvider);
    final List<String> shapes =
        ref.watch(catalogFacetsProvider).value?.shapes ?? const <String>[];

    Widget heading(String text) => Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.lg,
        AppSpacing.md,
        AppSpacing.sm,
      ),
      child: Text(
        text,
        style: theme.textTheme.titleSmall?.copyWith(
          fontWeight: FontWeight.w700,
        ),
      ),
    );

    return ListView(
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: const EdgeInsets.only(bottom: AppSpacing.xl),
      children: <Widget>[
        heading(CatalogStrings.searchBrowseCategories),
        ...categories.when(
          loading: () => const <Widget>[
            Shimmer(
              child: Column(
                children: <Widget>[
                  ShimmerListTile(),
                  ShimmerListTile(),
                  ShimmerListTile(),
                ],
              ),
            ),
          ],
          error: (Object error, StackTrace _) => <Widget>[
            InlineSectionError(
              error: error,
              onRetry: () => ref.invalidate(categoriesProvider),
            ),
          ],
          data: (List<Category> data) => data.isEmpty
              ? const <Widget>[
                  AnimatedEmptyState(
                    art: EmptyArt.search,
                    title: CatalogStrings.searchPrompt,
                    message: CatalogStrings.searchPromptBody,
                  ),
                ]
              : <Widget>[
                  for (int i = 0; i < data.length; i++)
                    FadeSlideIn(
                      index: i,
                      child: _CategoryRow(
                        category: data[i],
                        onFill: () => onFill(data[i].name),
                      ),
                    ),
                ],
        ),
        if (shapes.isNotEmpty) ...<Widget>[
          heading(CatalogStrings.searchBrowseShapes),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
            child: Wrap(
              spacing: AppSpacing.sm,
              runSpacing: AppSpacing.sm,
              children: <Widget>[
                for (final String s in shapes)
                  PillChip(
                    label: s,
                    selected: false,
                    onTap: () => context.push(shopLocation(shape: s)),
                  ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class _CategoryRow extends StatelessWidget {
  const _CategoryRow({required this.category, required this.onFill});

  final Category category;
  final VoidCallback onFill;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return ListTile(
      contentPadding: const EdgeInsets.only(
        left: AppSpacing.md,
        right: AppSpacing.xs,
      ),
      leading: Icon(AppIcons.search, color: theme.colorScheme.onSurfaceVariant),
      title: Text(category.name),
      onTap: () => context.push(Routes.categoryOf(category.slug)),
      trailing: IconButton(
        tooltip: CatalogStrings.searchFill(category.name),
        icon: Icon(
          PhosphorIconsRegular.arrowUpLeft,
          color: theme.colorScheme.onSurfaceVariant,
        ),
        onPressed: onFill,
      ),
    );
  }
}
