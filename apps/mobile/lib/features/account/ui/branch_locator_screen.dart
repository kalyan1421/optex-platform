import 'dart:io' show Platform;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/router/routes.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../clinical/domain/nairobi_time.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/branch.dart';
import '../state/branch_providers.dart';
import 'widgets/branch_map.dart';
import '../../../core/reloading.dart';

/// The Branches tab: find a shop, see whether it is open, call it, get there,
/// or book an eye test at it (P0-7).
///
/// Distance sorting is an enhancement layered on top of a list that always
/// works. Location is asked for only when the locate button is tapped, nothing
/// is hidden behind it, and every refusal path ends somewhere the customer can
/// act — which is what "denial is never a blocker" has to mean in practice.
class BranchLocatorScreen extends ConsumerStatefulWidget {
  const BranchLocatorScreen({super.key});

  @override
  ConsumerState<BranchLocatorScreen> createState() =>
      _BranchLocatorScreenState();
}

class _BranchLocatorScreenState extends ConsumerState<BranchLocatorScreen> {
  final TextEditingController _search = TextEditingController();
  BranchFilter _filter = const BranchFilter();
  bool _showMap = false;
  String? _selectedPin;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  void _setFilter(BranchFilter next) => setState(() => _filter = next);

  void _clearFilters() {
    _search.clear();
    _setFilter(const BranchFilter());
  }

  /// The locate button does whatever can actually move the customer forward
  /// from where location stands now.
  ///
  /// Always asks the phone first: location may have been allowed in Settings
  /// since. Settings opens only when it was blocked before this tap and still
  /// is, so the first refusal explains itself instead of throwing them out.
  Future<void> _locate(BranchLocatorState state) async {
    final BranchLocatorController controller = ref.read(
      branchLocatorProvider.notifier,
    );
    final LocationAccess before = state.access;
    await controller.requestLocation();
    if (!mounted) return;
    final LocationAccess? now = ref.read(branchLocatorProvider).value?.access;
    if (now != before) return;
    if (now == LocationAccess.deniedForever) {
      await controller.openSettings(locationServices: false);
    } else if (now == LocationAccess.serviceDisabled) {
      await controller.openSettings(locationServices: true);
    }
  }

  /// Applies the search and chips. "Open now" also asks for today's closures
  /// of the branches whose hours say open, so a public holiday is respected —
  /// and only then, so the plain list never fans out a request per branch.
  List<BranchDistance> _visible(BranchLocatorState state, DateTime now) {
    final Map<String, String> closed = <String, String>{};
    if (_filter.openNow) {
      final String date = dateKeyOf(now);
      for (final BranchDistance e in state.branches) {
        if (e.branch.hours.isOpenAt(now) != true) continue;
        final String? reason = ref
            .watch(branchClosureProvider((branchId: e.branch.id, date: date)))
            .value;
        if (reason != null) closed[e.branch.id] = reason;
      }
    }
    return _filter.apply(state.branches, now: now, closedToday: closed);
  }

  @override
  Widget build(BuildContext context) {
    final AsyncValue<BranchLocatorState> locator = ref.watch(
      branchLocatorProvider,
    );

    return Scaffold(
      appBar: AppBar(
        // A tab root: the bottom bar is the way out, so no back arrow.
        title: const Text('Find a branch'),
        actions: const <Widget>[HeaderActions()],
      ),
      body: locator.when(
        loading: () => const _LocatorSkeleton(),
        error: (Object error, StackTrace _) => AppErrorView(
          error: error,
          onRetry: () => ref.read(branchLocatorProvider.notifier).refresh(),
        ),
        data: (BranchLocatorState state) {
          if (state.branches.isEmpty) {
            return AnimatedEmptyState(
              art: EmptyArt.branches,
              title: 'No branches listed right now',
              message:
                  'We could not find any open branches just now. '
                  'Please try again in a moment.',
              action: OutlinedButton.icon(
                onPressed: () =>
                    ref.read(branchLocatorProvider.notifier).refresh(),
                icon: const Icon(AppIcons.refresh, size: 18),
                label: const Text('Try again'),
              ),
            );
          }
          return _body(state);
        },
      ),
    );
  }

  Widget _body(BranchLocatorState state) {
    final DateTime now = nairobiWallClock();
    final List<BranchDistance> visible = _visible(state, now);
    final List<Branch> all = <Branch>[
      for (final BranchDistance e in state.branches) e.branch,
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            AppSpacing.sm,
            AppSpacing.md,
            0,
          ),
          child: _SearchField(
            controller: _search,
            locating: state.locating,
            located: state.access == LocationAccess.granted,
            onChanged: (String q) => _setFilter(_filter.copyWith(query: q)),
            onClear: () {
              _search.clear();
              _setFilter(_filter.copyWith(query: ''));
            },
            onLocate: () => _locate(state),
          ),
        ),
        _LocationLine(state: state, onAction: () => _locate(state)),
        _FilterRow(filter: _filter, branches: all, onChanged: _setFilter),
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            AppSpacing.sm,
            AppSpacing.md,
            AppSpacing.sm,
          ),
          child: Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  visible.length == all.length
                      ? '${all.length} ${all.length == 1 ? 'branch' : 'branches'}'
                      : '${visible.length} of ${all.length} branches',
                  style: Theme.of(context).textTheme.labelLarge?.copyWith(
                    color: Theme.of(context).colorScheme.onSurfaceVariant,
                  ),
                ),
              ),
              _ViewToggle(
                showMap: _showMap,
                onChanged: (bool map) => setState(() => _showMap = map),
              ),
            ],
          ),
        ),
        Expanded(
          child: AnimatedSwitcher(
            duration: MediaQuery.disableAnimationsOf(context)
                ? Duration.zero
                : AppMotion.medium,
            switchInCurve: AppMotion.enter,
            switchOutCurve: AppMotion.exit,
            child: _showMap ? _mapView(visible, now) : _listView(visible, now),
          ),
        ),
      ],
    );
  }

  Widget _listView(List<BranchDistance> visible, DateTime now) {
    if (visible.isEmpty) {
      return AnimatedEmptyState(
        key: const ValueKey<String>('branches-none-match'),
        art: EmptyArt.search,
        title: 'No branch matches that',
        message: 'Try another name or town, or clear the filters.',
        action: OutlinedButton(
          onPressed: _clearFilters,
          child: const Text('Clear filters'),
        ),
      );
    }
    return RefreshIndicator(
      key: const ValueKey<String>('branches-list'),
      onRefresh: () => pullToRefresh(
        context,
        ref.read(branchLocatorProvider.notifier).refresh,
      ),
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.md,
          AppSpacing.xs,
          AppSpacing.md,
          AppSpacing.xl,
        ),
        itemCount: visible.length,
        separatorBuilder: (_, _) => const SizedBox(height: AppSpacing.md),
        itemBuilder: (BuildContext context, int index) => FadeSlideIn(
          key: ValueKey<String>(visible[index].branch.id),
          index: index,
          child: BranchCard(entry: visible[index], now: now),
        ),
      ),
    );
  }

  Widget _mapView(List<BranchDistance> visible, DateTime now) {
    final List<Branch> plotted = <Branch>[
      for (final BranchDistance e in visible)
        if (e.branch.hasCoordinates) e.branch,
    ];
    if (plotted.isEmpty) {
      return AnimatedEmptyState(
        key: const ValueKey<String>('branches-map-empty'),
        art: EmptyArt.addresses,
        title: 'No map pins to show',
        message: visible.isEmpty
            ? 'No branch matches that. Clear the filters to see them all.'
            : 'These branches have no map location yet. Switch to the list '
                  'to call them or get directions.',
        action: OutlinedButton(
          onPressed: visible.isEmpty
              ? _clearFilters
              : () => setState(() => _showMap = false),
          child: Text(visible.isEmpty ? 'Clear filters' : 'Show the list'),
        ),
      );
    }
    final int unplotted = visible.length - plotted.length;
    return Padding(
      key: const ValueKey<String>('branches-map'),
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        0,
        AppSpacing.md,
        AppSpacing.md,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Expanded(
            child: BranchMap(
              branches: plotted,
              selectedId: _selectedPin,
              onTap: (Branch b) {
                setState(() => _selectedPin = b.id);
                _showBranchSheet(
                  context,
                  visible.firstWhere((BranchDistance e) => e.branch.id == b.id),
                  now,
                ).whenComplete(() {
                  if (mounted) setState(() => _selectedPin = null);
                });
              },
            ),
          ),
          if (unplotted > 0)
            Padding(
              padding: const EdgeInsets.only(top: AppSpacing.sm),
              child: Text(
                '$unplotted ${unplotted == 1 ? 'branch has' : 'branches have'} '
                'no map pin yet — you will find '
                '${unplotted == 1 ? 'it' : 'them'} in the list.',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// A tapped map pin opens that branch's card, with the same call, directions
/// and booking actions as the list. Opened on the root navigator so the sheet
/// sits above the tab bar.
Future<void> _showBranchSheet(
  BuildContext context,
  BranchDistance entry,
  DateTime now,
) => showOptexSheet<void>(
  Navigator.of(context, rootNavigator: true).context,
  title: entry.branch.name,
  child: BranchCard(entry: entry, now: now, showBand: false),
);

// ─── Search and filters ─────────────────────────────────────────────────────

class _SearchField extends StatelessWidget {
  const _SearchField({
    required this.controller,
    required this.locating,
    required this.located,
    required this.onChanged,
    required this.onClear,
    required this.onLocate,
  });

  final TextEditingController controller;
  final bool locating;
  final bool located;
  final ValueChanged<String> onChanged;
  final VoidCallback onClear;
  final VoidCallback onLocate;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return TextField(
      controller: controller,
      onChanged: onChanged,
      textInputAction: TextInputAction.search,
      onTapOutside: (_) => FocusManager.instance.primaryFocus?.unfocus(),
      decoration: InputDecoration(
        hintText: 'Search by branch, street or town',
        prefixIcon: const Icon(AppIcons.search, size: 20),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.md,
          vertical: AppSpacing.sm + AppSpacing.xs,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(AppRadius.pill),
          borderSide: BorderSide(color: Theme.of(context).dividerColor),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(AppRadius.pill),
          borderSide: BorderSide(color: Theme.of(context).dividerColor),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(AppRadius.pill),
          borderSide: BorderSide(color: scheme.primary, width: 1.5),
        ),
        suffixIcon: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            ValueListenableBuilder<TextEditingValue>(
              valueListenable: controller,
              builder: (BuildContext context, TextEditingValue value, _) =>
                  value.text.isEmpty
                  ? const SizedBox.shrink()
                  : IconButton(
                      tooltip: 'Clear search',
                      icon: const Icon(AppIcons.close, size: 18),
                      onPressed: onClear,
                    ),
            ),
            IconButton(
              tooltip: located
                  ? 'Update my location'
                  : 'Show the nearest branch first',
              onPressed: locating ? null : onLocate,
              icon: locating
                  ? SizedBox.square(
                      dimension: 18,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: scheme.primary,
                      ),
                    )
                  : Icon(
                      located ? PhosphorIconsFill.crosshair : AppIcons.locate,
                      color: scheme.primary,
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

/// One line under the search box saying how the list is ordered, with the
/// one action that can change it. Never a dead end: a permanent denial gets a
/// settings shortcut, a missing fix gets a retry.
class _LocationLine extends StatelessWidget {
  const _LocationLine({required this.state, required this.onAction});

  final BranchLocatorState state;
  final VoidCallback onAction;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final (
      IconData icon,
      String message,
      String? action,
    ) = switch (state.access) {
      LocationAccess.granted => (
        AppIcons.directions,
        'Nearest first, from where you are now.',
        null,
      ),
      LocationAccess.notAsked => (
        AppIcons.locate,
        'Listed A–Z. Tap the target to see the nearest first.',
        null,
      ),
      LocationAccess.denied => (
        AppIcons.info,
        'Location not shared, so branches are listed A–Z.',
        'Try again',
      ),
      LocationAccess.deniedForever => (
        AppIcons.info,
        'Location is off for Optex in your phone settings.',
        'Open settings',
      ),
      LocationAccess.serviceDisabled => (
        AppIcons.info,
        'Location services are switched off on this phone.',
        'Turn on',
      ),
      LocationAccess.unavailable => (
        AppIcons.info,
        'We could not find your location just now.',
        'Try again',
      ),
    };

    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.sm,
        AppSpacing.md,
        0,
      ),
      child: Row(
        children: <Widget>[
          Icon(icon, size: 16, color: theme.colorScheme.onSurfaceVariant),
          const SizedBox(width: AppSpacing.xs),
          Expanded(
            child: Text(
              message,
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ),
          if (action != null)
            TextButton(
              onPressed: state.locating ? null : onAction,
              style: TextButton.styleFrom(
                visualDensity: VisualDensity.compact,
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              child: Text(action),
            ),
        ],
      ),
    );
  }
}

class _FilterRow extends StatelessWidget {
  const _FilterRow({
    required this.filter,
    required this.branches,
    required this.onChanged,
  });

  final BranchFilter filter;
  final List<Branch> branches;
  final ValueChanged<BranchFilter> onChanged;

  @override
  Widget build(BuildContext context) {
    final bool anyHours = branches.any((Branch b) => !b.hours.isEmpty);
    final bool sunday = BranchFilter.sundayMatters(branches);
    final List<String> towns = BranchFilter.townsOf(branches);
    if (!anyHours && !sunday && towns.isEmpty) return const SizedBox.shrink();

    return SizedBox(
      height:
          textBoxHeight(context, fixed: 12, text: 24) +
          AppSpacing.sm +
          AppSpacing.xs,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.md,
          AppSpacing.sm + AppSpacing.xs,
          AppSpacing.md,
          0,
        ),
        children: <Widget>[
          if (anyHours)
            _FilterPill(
              label: 'Open now',
              icon: AppIcons.clock,
              selected: filter.openNow,
              onTap: () => onChanged(filter.copyWith(openNow: !filter.openNow)),
            ),
          if (sunday)
            _FilterPill(
              label: 'Open Sunday',
              icon: AppIcons.calendar,
              selected: filter.openSunday,
              onTap: () =>
                  onChanged(filter.copyWith(openSunday: !filter.openSunday)),
            ),
          for (final String town in towns)
            _FilterPill(
              label: town,
              icon: AppIcons.pin,
              selected: filter.town == town,
              onTap: () => onChanged(
                filter.town == town
                    ? filter.copyWith(clearTown: true)
                    : filter.copyWith(town: town),
              ),
            ),
        ],
      ),
    );
  }
}

/// A filter chip whose fill animates in when chosen.
class _FilterPill extends StatelessWidget {
  const _FilterPill({
    required this.label,
    required this.icon,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final IconData icon;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final Color fg = selected ? scheme.onPrimary : scheme.onSurface;
    return Padding(
      padding: const EdgeInsets.only(right: AppSpacing.sm),
      child: Semantics(
        button: true,
        selected: selected,
        child: PressScale(
          child: InkWell(
            onTap: onTap,
            borderRadius: BorderRadius.circular(AppRadius.pill),
            child: AnimatedContainer(
              duration: AppMotion.fast,
              curve: AppMotion.enter,
              height: textBoxHeight(context, fixed: 12, text: 24),
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
              decoration: BoxDecoration(
                color: selected ? scheme.primary : scheme.surface,
                borderRadius: BorderRadius.circular(AppRadius.pill),
                border: Border.all(
                  color: selected ? scheme.primary : theme.dividerColor,
                ),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(
                    selected ? AppIcons.check : icon,
                    size: 16,
                    color: selected ? fg : scheme.primary,
                  ),
                  const SizedBox(width: AppSpacing.xs + 2),
                  Text(
                    label,
                    style: theme.textTheme.labelLarge?.copyWith(
                      color: fg,
                      fontWeight: FontWeight.w600,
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

/// List / Map segmented switch.
class _ViewToggle extends StatelessWidget {
  const _ViewToggle({required this.showMap, required this.onChanged});

  final bool showMap;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    Widget segment(String label, IconData icon, bool map) {
      final bool on = showMap == map;
      final Color fg = on
          ? theme.colorScheme.onPrimary
          : theme.colorScheme.onSurface;
      return Semantics(
        button: true,
        selected: on,
        label: '$label view',
        excludeSemantics: true,
        onTap: () => onChanged(map),
        child: InkWell(
          onTap: () => onChanged(map),
          borderRadius: BorderRadius.circular(AppRadius.pill),
          child: AnimatedContainer(
            duration: AppMotion.fast,
            curve: AppMotion.enter,
            height: textBoxHeight(context, fixed: 8, text: 24),
            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
            decoration: BoxDecoration(
              color: on ? theme.colorScheme.primary : null,
              borderRadius: BorderRadius.circular(AppRadius.pill),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(icon, size: 16, color: fg),
                const SizedBox(width: AppSpacing.xs),
                Text(
                  label,
                  style: theme.textTheme.labelLarge?.copyWith(
                    color: fg,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    }

    return Container(
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(AppRadius.pill),
        border: Border.all(color: theme.dividerColor),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          segment('List', AppIcons.viewList, false),
          segment('Map', AppIcons.map, true),
        ],
      ),
    );
  }
}

// ─── Branch card ────────────────────────────────────────────────────────────

/// One branch: a branded band with its name, whether it is open right now,
/// its address, and call / directions / book.
///
/// The band is Optex colours and a storefront glyph rather than a photo: we
/// have no photos of the branches, and a stock picture of somebody else's
/// shop front would be a small lie on every card.
class BranchCard extends ConsumerStatefulWidget {
  const BranchCard({
    super.key,
    required this.entry,
    required this.now,
    this.showBand = true,
  });

  final BranchDistance entry;

  /// Nairobi wall-clock time to judge "open now" against.
  final DateTime now;

  /// False inside the map sheet, whose title already names the branch.
  final bool showBand;

  @override
  ConsumerState<BranchCard> createState() => _BranchCardState();
}

class _BranchCardState extends ConsumerState<BranchCard> {
  bool _hoursExpanded = false;

  Branch get _branch => widget.entry.branch;

  void _report(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(message)));
  }

  /// `canLaunchUrl` is deliberately not consulted. On Android 11+ it needs a
  /// `<queries>` entry for `tel:`/`geo:` in the manifest — which this slice
  /// must not edit — and returns false without one even though the launch
  /// itself would succeed. Attempting the launch and handling the failure is
  /// both more honest and more portable.
  Future<bool> _tryLaunch(Uri uri) async {
    try {
      return await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      return false;
    }
  }

  Future<void> _dial() async {
    final String? phone = _branch.phone;
    if (phone == null || phone.trim().isEmpty) return;
    final Uri uri = Uri(
      scheme: 'tel',
      path: phone.replaceAll(RegExp(r'[\s()-]'), ''),
    );
    if (!await _tryLaunch(uri)) {
      _report('No dialler available. The number is $phone.');
    }
  }

  /// Apple Maps on iOS, the `geo:` chooser on Android, and a Google Maps web
  /// URL as the fallback for both — so a device with no map app still ends up
  /// looking at the right place in a browser.
  Future<void> _openMap() async {
    final String query = _branch.address?.trim().isNotEmpty ?? false
        ? '${_branch.name}, ${_branch.address}'
        : _branch.name;
    final String encoded = Uri.encodeComponent(query);

    final List<Uri> candidates = <Uri>[
      if (_branch.hasCoordinates)
        if (!kIsWeb && Platform.isIOS)
          Uri.parse(
            'https://maps.apple.com/?ll=${_branch.lat},${_branch.lng}&q=$encoded',
          )
        else
          Uri.parse(
            'geo:${_branch.lat},${_branch.lng}?q=${_branch.lat},${_branch.lng}($encoded)',
          ),
      // The client-supplied share link already points at the right pin, which
      // beats a text search on an address like "Ground floor".
      if (!_branch.hasCoordinates && (_branch.mapsUrl?.isNotEmpty ?? false))
        Uri.parse(_branch.mapsUrl!),
      Uri.parse(
        _branch.hasCoordinates
            ? 'https://www.google.com/maps/search/?api=1&query=${_branch.lat},${_branch.lng}'
            : 'https://www.google.com/maps/search/?api=1&query=$encoded',
      ),
    ];

    for (final Uri uri in candidates) {
      if (await _tryLaunch(uri)) return;
    }
    _report('Could not open a map app for this branch.');
  }

  void _book() {
    final String path =
        '${Routes.appointmentBooking}?branch=${Uri.encodeQueryComponent(_branch.id)}';
    final GoRouter? router = GoRouter.maybeOf(context);
    // Close the map sheet first, when the card sits in one.
    if (!widget.showBand) Navigator.of(context).maybePop();
    router?.push(path);
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final Branch branch = _branch;
    final bool hasAddress = branch.address?.trim().isNotEmpty ?? false;
    final bool hasPhone = branch.phone?.trim().isNotEmpty ?? false;
    // Slimmer sides than the default, so "Directions" fits half a small phone.
    final ButtonStyle tightButton = OutlinedButton.styleFrom(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm),
    );
    final Widget directions = OutlinedButton.icon(
      style: tightButton,
      onPressed: _openMap,
      icon: const Icon(AppIcons.directions, size: 18),
      label: const Text('Directions'),
    );

    final String? closure = ref
        .watch(
          branchClosureProvider((
            branchId: branch.id,
            date: dateKeyOf(widget.now),
          )),
        )
        .value;
    final BranchStatus status = BranchStatus.of(
      branch.hours,
      widget.now,
      closure: closure,
    );
    final Widget weekHours = _hoursExpanded
        ? _WeekHours(hours: branch.hours, today: widget.now.weekday)
        : const SizedBox(width: double.infinity);

    final Widget body = Padding(
      padding: EdgeInsets.fromLTRB(
        widget.showBand ? AppSpacing.md : 0,
        AppSpacing.md,
        widget.showBand ? AppSpacing.md : 0,
        widget.showBand ? AppSpacing.md : 0,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (!widget.showBand && widget.entry.distanceLabel != null)
            Padding(
              padding: const EdgeInsets.only(bottom: AppSpacing.sm),
              child: Align(
                alignment: Alignment.centerLeft,
                child: TagChip(
                  label: widget.entry.distanceLabel!,
                  icon: AppIcons.directions,
                ),
              ),
            ),
          _StatusRow(
            status: status,
            expandable: !branch.hours.isEmpty,
            expanded: _hoursExpanded,
            onTap: () => setState(() => _hoursExpanded = !_hoursExpanded),
          ),
          // AnimatedSize cannot take a zero duration (it re-lays itself out
          // mid-layout), so reduced motion swaps the hours in directly.
          if (MediaQuery.disableAnimationsOf(context))
            weekHours
          else
            AnimatedSize(
              duration: AppMotion.medium,
              curve: AppMotion.enter,
              alignment: Alignment.topCenter,
              child: weekHours,
            ),
          if (hasAddress) ...<Widget>[
            const SizedBox(height: AppSpacing.sm),
            _InfoRow(icon: AppIcons.pin, text: branch.address!),
          ],
          const SizedBox(height: AppSpacing.md),
          if (hasPhone)
            ButtonPair(
              minWidth: 104,
              gap: AppSpacing.sm,
              start: OutlinedButton.icon(
                style: tightButton,
                onPressed: _dial,
                icon: const Icon(AppIcons.phone, size: 18),
                label: const Text('Call'),
              ),
              end: directions,
            )
          else
            directions,
          const SizedBox(height: AppSpacing.sm),
          FilledButton.icon(
            onPressed: _book,
            icon: const Icon(AppIcons.calendar, size: 18),
            label: const Text('Book an eye test here'),
          ),
        ],
      ),
    );

    if (!widget.showBand) return body;

    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: scheme.surface,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(color: theme.dividerColor),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _BrandBand(branch: branch, distance: widget.entry.distanceLabel),
          body,
        ],
      ),
    );
  }
}

/// The card's header: brand blue fading towards the brand's dark, a large
/// faint storefront glyph, and the branch's name and town in white.
class _BrandBand extends StatelessWidget {
  const _BrandBand({required this.branch, this.distance});

  final Branch branch;
  final String? distance;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Color base = theme.colorScheme.primary;
    final Color onBand = theme.colorScheme.onPrimary;
    final bool hasTown = branch.town?.trim().isNotEmpty ?? false;

    return Container(
      constraints: const BoxConstraints(minHeight: 84),
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: <Color>[base, Color.lerp(base, AppColors.brandDark, 0.35)!],
        ),
      ),
      child: Stack(
        children: <Widget>[
          Positioned(
            right: -14,
            bottom: -22,
            child: ExcludeSemantics(
              child: Icon(
                PhosphorIconsLight.storefront,
                size: 112,
                color: onBand.withValues(alpha: 0.1),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child: Row(
              children: <Widget>[
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(
                    color: onBand.withValues(alpha: 0.16),
                    shape: BoxShape.circle,
                  ),
                  child: Icon(AppIcons.branches, color: onBand, size: 22),
                ),
                const SizedBox(width: AppSpacing.md),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        branch.name,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.titleMedium?.copyWith(
                          color: onBand,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      if (hasTown)
                        Text(
                          branch.town!.trim(),
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: onBand.withValues(alpha: 0.8),
                          ),
                        ),
                    ],
                  ),
                ),
                if (distance != null) ...<Widget>[
                  const SizedBox(width: AppSpacing.sm),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AppSpacing.sm,
                      vertical: AppSpacing.xs,
                    ),
                    decoration: BoxDecoration(
                      color: onBand.withValues(alpha: 0.18),
                      borderRadius: BorderRadius.circular(AppRadius.pill),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        Icon(AppIcons.directions, size: 12, color: onBand),
                        const SizedBox(width: AppSpacing.xs),
                        Text(
                          distance!,
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: onBand,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Dot, "Open now", "until 6:00 PM", and a caret that opens the week.
class _StatusRow extends StatelessWidget {
  const _StatusRow({
    required this.status,
    required this.expandable,
    required this.expanded,
    required this.onTap,
  });

  final BranchStatus status;
  final bool expandable;
  final bool expanded;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Color tone = switch (status.state) {
      OpenState.open => AppColors.success,
      OpenState.closed => AppColors.danger,
      OpenState.unknown => theme.colorScheme.onSurfaceVariant,
    };
    final Widget row = Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
      child: Row(
        children: <Widget>[
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(color: tone, shape: BoxShape.circle),
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Text.rich(
              TextSpan(
                children: <InlineSpan>[
                  TextSpan(
                    text: status.headline,
                    style: TextStyle(color: tone, fontWeight: FontWeight.w700),
                  ),
                  if (status.detail != null)
                    TextSpan(
                      text: ' · ${status.detail}',
                      style: TextStyle(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                ],
              ),
              style: theme.textTheme.bodyMedium,
            ),
          ),
          if (expandable)
            AnimatedRotation(
              turns: expanded ? 0.5 : 0,
              duration: AppMotion.fast,
              child: Icon(
                AppIcons.chevronDown,
                size: 18,
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
        ],
      ),
    );
    if (!expandable) return row;
    return Semantics(
      button: true,
      expanded: expanded,
      hint: expanded ? 'Hide opening hours' : 'Show opening hours',
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(AppRadius.sm),
        child: row,
      ),
    );
  }
}

class _WeekHours extends StatelessWidget {
  const _WeekHours({required this.hours, required this.today});

  final BranchHours hours;
  final int today;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.xs,
        0,
        AppSpacing.xs,
      ),
      child: Column(
        children: <Widget>[
          for (final (int day, DayHours? dayHours) in hours.week)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 2),
              child: Row(
                children: <Widget>[
                  SizedBox(
                    // Room for "Wednesday" at any text size.
                    width: 28 + 76 * textGrowth(context),
                    child: Text(
                      BranchHours.labelFor(day),
                      style: theme.textTheme.bodySmall?.copyWith(
                        fontWeight: day == today
                            ? FontWeight.w700
                            : FontWeight.w400,
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ),
                  Expanded(
                    child: Text(
                      dayHours?.display ?? 'Closed',
                      style: theme.textTheme.bodySmall?.copyWith(
                        fontWeight: day == today
                            ? FontWeight.w700
                            : FontWeight.w400,
                      ),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.icon, required this.text});

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        FirstLineIcon(
          icon,
          size: 16,
          style: theme.textTheme.bodyMedium,
          color: theme.colorScheme.onSurfaceVariant,
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(child: Text(text, style: theme.textTheme.bodyMedium)),
      ],
    );
  }
}

// ─── Loading ────────────────────────────────────────────────────────────────

class _LocatorSkeleton extends StatelessWidget {
  const _LocatorSkeleton();

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Finding branches',
    liveRegion: true,
    child: Shimmer(
      child: SingleChildScrollView(
        physics: const NeverScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.md,
          AppSpacing.sm,
          AppSpacing.md,
          AppSpacing.md,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            const ShimmerBox(height: 48, radius: AppRadius.pill),
            const SizedBox(height: AppSpacing.md),
            const Row(
              children: <Widget>[
                ShimmerBox(width: 96, height: 34, radius: AppRadius.pill),
                SizedBox(width: AppSpacing.sm),
                ShimmerBox(width: 110, height: 34, radius: AppRadius.pill),
                SizedBox(width: AppSpacing.sm),
                ShimmerBox(width: 80, height: 34, radius: AppRadius.pill),
              ],
            ),
            const SizedBox(height: AppSpacing.md),
            for (int i = 0; i < 3; i++) ...<Widget>[
              const ShimmerBox(height: 84, radius: AppRadius.lg),
              const SizedBox(height: AppSpacing.sm),
              const FractionallySizedBox(
                widthFactor: 0.6,
                child: ShimmerBox(height: 14),
              ),
              const SizedBox(height: AppSpacing.sm),
              const FractionallySizedBox(
                widthFactor: 0.85,
                child: ShimmerBox(height: 12),
              ),
              const SizedBox(height: AppSpacing.sm),
              const ShimmerBox(height: 44, radius: AppRadius.md),
              const SizedBox(height: AppSpacing.lg),
            ],
          ],
        ),
      ),
    ),
  );
}
