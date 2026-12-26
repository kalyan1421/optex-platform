import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../../core/widgets/async_views.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../account/state/branch_providers.dart';
import '../../../clinical/domain/nairobi_time.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/branch_choice.dart';
import '../../domain/checkout_draft.dart';
import '../../domain/delivery_options.dart';
import '../../state/checkout_providers.dart';

/// Opens the searchable branch list and resolves to the branch tapped, or
/// null when the sheet is closed.
///
/// Sorted nearest-first only when location permission was already granted
/// ([pickupOriginProvider] never asks); alphabetical otherwise.
Future<PickupBranch?> showBranchPickerSheet(
  BuildContext context, {
  String? selectedId,
}) => showOptexSheet<PickupBranch>(
  context,
  title: 'Collect from a branch',
  scrollable: false,
  child: BranchPickerBody(selectedId: selectedId),
);

class BranchPickerBody extends ConsumerStatefulWidget {
  const BranchPickerBody({super.key, this.selectedId});

  final String? selectedId;

  @override
  ConsumerState<BranchPickerBody> createState() => _BranchPickerBodyState();
}

class _BranchPickerBodyState extends ConsumerState<BranchPickerBody> {
  final TextEditingController _search = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final AsyncValue<List<PickupBranch>> branches = ref.watch(
      pickupBranchesProvider,
    );
    final GeoPoint? origin = ref.watch(pickupOriginProvider).value;
    final Size screen = MediaQuery.sizeOf(context);
    final double height = math.max(
      240,
      (screen.height - MediaQuery.viewInsetsOf(context).bottom) * 0.6,
    );

    return SizedBox(
      height: height,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          TextField(
            key: const Key('branch-search'),
            controller: _search,
            textInputAction: TextInputAction.search,
            onChanged: (String v) => setState(() => _query = v),
            onTapOutside: (_) => FocusManager.instance.primaryFocus?.unfocus(),
            decoration: InputDecoration(
              hintText: 'Search by branch, street or town',
              prefixIcon: const Icon(AppIcons.search),
              suffixIcon: _query.isEmpty
                  ? null
                  : IconButton(
                      tooltip: 'Clear search',
                      icon: const Icon(AppIcons.close),
                      onPressed: () => setState(() {
                        _search.clear();
                        _query = '';
                      }),
                    ),
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: <Widget>[
              Icon(
                origin != null ? AppIcons.locate : AppIcons.sort,
                size: 14,
                color: theme.colorScheme.onSurfaceVariant,
              ),
              const SizedBox(width: AppSpacing.xs),
              Expanded(
                child: Text(
                  origin != null
                      ? 'Nearest to you first'
                      : 'In alphabetical order',
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          Expanded(
            child: branches.when(
              loading: () => const ShimmerList(
                count: 5,
                semanticLabel: 'Loading branches',
              ),
              error: (Object error, StackTrace stack) => AppErrorView(
                error: error,
                onRetry: () => ref.invalidate(pickupBranchesProvider),
              ),
              data: (List<PickupBranch> all) {
                final List<BranchOption> shown = branchOptions(
                  all,
                  origin: origin,
                  query: _query,
                );
                if (shown.isEmpty) {
                  return AnimatedEmptyState(
                    art: EmptyArt.branches,
                    title: all.isEmpty
                        ? 'No branches are taking collections'
                        : 'No branch matches "${_query.trim()}"',
                    message: all.isEmpty
                        ? 'Choose delivery instead, or try again later.'
                        : 'Try a town or a street name.',
                  );
                }
                // Branch hours are Nairobi hours, whatever the phone's zone.
                final DateTime now = nairobiWallClock();
                return ListView.separated(
                  padding: EdgeInsets.zero,
                  itemCount: shown.length,
                  separatorBuilder: (_, _) =>
                      const SizedBox(height: AppSpacing.sm),
                  itemBuilder: (BuildContext context, int i) => BranchRow(
                    option: shown[i],
                    now: now,
                    selected: shown[i].branch.id == widget.selectedId,
                    onTap: () => Navigator.of(context).pop(shown[i].branch),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

/// One branch in the picker: name, where it is, today's hours (or today's
/// closure), distance.
class BranchRow extends ConsumerWidget {
  const BranchRow({
    super.key,
    required this.option,
    required this.now,
    required this.selected,
    required this.onTap,
  });

  final BranchOption option;
  final DateTime now;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final PickupBranch b = option.branch;
    final String? closure = ref
        .watch(branchClosureProvider((branchId: b.id, date: dateKeyOf(now))))
        .value;
    final String? today = b.todayLabel(now, closure: closure);
    final String? distance = option.distanceLabel;

    return PressScale(
      child: Material(
        key: Key('branch-row-${b.id}'),
        color: selected
            ? scheme.primary.withValues(alpha: 0.05)
            : scheme.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.md),
          side: BorderSide(
            color: selected ? scheme.primary : theme.dividerColor,
          ),
        ),
        clipBehavior: Clip.antiAlias,
        child: ButtonInk(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Icon(AppIcons.branches, color: scheme.primary),
                const SizedBox(width: AppSpacing.md),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        'Optex ${b.name}',
                        style: theme.textTheme.titleSmall?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      if (b.where != null)
                        Text(
                          b.where!,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: scheme.onSurfaceVariant,
                          ),
                        ),
                      if (today != null) ...<Widget>[
                        const SizedBox(height: AppSpacing.xs),
                        BranchHoursLine(label: today),
                      ],
                    ],
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: <Widget>[
                    if (selected)
                      Icon(
                        PhosphorIconsFill.checkCircle,
                        color: scheme.primary,
                        size: 20,
                      ),
                    if (distance != null)
                      Padding(
                        padding: const EdgeInsets.only(top: AppSpacing.xs),
                        child: Text(
                          distance,
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: scheme.onSurfaceVariant,
                          ),
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// "Open today 09:00–18:00" with a clock, in red when closed today.
class BranchHoursLine extends StatelessWidget {
  const BranchHoursLine({super.key, required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final bool closed = label.startsWith('Closed');
    final Color tone = closed
        ? theme.colorScheme.error
        : theme.colorScheme.onSurfaceVariant;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Icon(AppIcons.clock, size: 14, color: tone),
        const SizedBox(width: AppSpacing.xs),
        Flexible(
          child: Text(
            label,
            style: theme.textTheme.bodySmall?.copyWith(color: tone),
          ),
        ),
      ],
    );
  }
}

/// The station list, for "Courier pickup station". Resolves to the station
/// tapped, or null when closed.
Future<PickupStation?> showStationPickerSheet(
  BuildContext context, {
  required List<PickupStation> stations,
  String? selectedId,
}) => showOptexSheet<PickupStation>(
  context,
  title: 'Courier pickup station',
  child: Builder(
    builder: (BuildContext sheet) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        for (final PickupStation s in stations) ...<Widget>[
          _StationRow(
            station: s,
            selected: s.id == selectedId,
            onTap: () => Navigator.of(sheet).pop(s),
          ),
          const SizedBox(height: AppSpacing.sm),
        ],
      ],
    ),
  ),
);

class _StationRow extends StatelessWidget {
  const _StationRow({
    required this.station,
    required this.selected,
    required this.onTap,
  });

  final PickupStation station;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    return Material(
      key: Key('station-row-${station.id}'),
      color: scheme.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.md),
        side: BorderSide(color: selected ? scheme.primary : theme.dividerColor),
      ),
      clipBehavior: Clip.antiAlias,
      child: ListTile(
        onTap: onTap,
        leading: Icon(PhosphorIconsLight.package, color: scheme.primary),
        title: Text(
          station.provider == null
              ? station.name
              : '${station.provider} · ${station.name}',
        ),
        subtitle: Text(
          <String?>[
            station.address,
            station.zoneName,
          ].whereType<String>().join(' · '),
        ),
        trailing: selected
            ? Icon(PhosphorIconsFill.checkCircle, color: scheme.primary)
            : null,
      ),
    );
  }
}
