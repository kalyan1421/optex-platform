import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../../core/widgets/async_views.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/appointment.dart';
import '../../domain/nairobi_time.dart';
import '../../state/appointments_providers.dart';
import 'clinical_chrome.dart';

/// How far ahead a customer may book.
///
/// A client-side horizon only: nothing in the API caps how far out a booking
/// can go. Sixty days is long enough for an annual check-up reminder to be
/// acted on and short enough that the date strip stays scannable.
const int kBookingHorizonDays = 60;

const List<String> _weekdays = <String>[
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
];
const List<String> _months = <String>[
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/// A horizontal strip of bookable days, in Nairobi time.
///
/// Days are generated from today forward rather than from a calendar month,
/// because the question a customer is answering is "how soon can I come in",
/// not "what does June look like". The full calendar is one tap away for the
/// rarer case of booking around a specific date.
class DateStrip extends StatefulWidget {
  const DateStrip({
    super.key,
    required this.selected,
    required this.onSelected,
    this.horizonDays = kBookingHorizonDays,
  });

  final String? selected;
  final ValueChanged<String> onSelected;
  final int horizonDays;

  @override
  State<DateStrip> createState() => _DateStripState();
}

class _DateStripState extends State<DateStrip> {
  double get _chipWidth => 28 + 36 * textGrowth(context);
  late final ScrollController _scroll = ScrollController(
    initialScrollOffset: _offsetFor(widget.selected),
  );

  DateTime get _today {
    final DateTime t = nairobiWallClock();
    return DateTime.utc(t.year, t.month, t.day);
  }

  /// Opens with the chosen day in view, so coming back to this step (or
  /// picking a day from the calendar) never hides the selection off-screen.
  double _offsetFor(String? key) {
    if (key == null) return 0;
    final DateTime? day = parseDateKey(key);
    if (day == null) return 0;
    final int index = day.difference(_today).inDays;
    if (index <= 1) return 0;
    return (index - 1) * (_chipWidth + AppSpacing.sm);
  }

  @override
  void didUpdateWidget(DateStrip old) {
    super.didUpdateWidget(old);
    if (old.selected != widget.selected && _scroll.hasClients) {
      final double target = _offsetFor(widget.selected)
          .clamp(0, _scroll.position.maxScrollExtent);
      final double viewport = _scroll.position.viewportDimension;
      final double current = _scroll.offset;
      // Only move when the chip is outside the visible window.
      if (target < current || target > current + viewport - _chipWidth) {
        _scroll.animateTo(
          target,
          duration: AppMotion.medium,
          curve: AppMotion.enter,
        );
      }
    }
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _pickFromCalendar() async {
    final DateTime first = _today;
    final DateTime? picked = await showDatePicker(
      context: context,
      initialDate: widget.selected == null
          ? first
          : (parseDateKey(widget.selected!) ?? first),
      firstDate: first,
      lastDate: first.add(Duration(days: widget.horizonDays)),
      helpText: 'Pick a day',
    );
    if (picked != null) widget.onSelected(dateKeyOf(picked));
  }

  @override
  Widget build(BuildContext context) {
    final DateTime today = _today;
    final List<DateTime> days = <DateTime>[
      for (int i = 0; i < widget.horizonDays; i++) today.add(Duration(days: i)),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        SizedBox(
          height: textBoxHeight(context, fixed: 24, text: 60),
          child: ListView.separated(
            controller: _scroll,
            scrollDirection: Axis.horizontal,
            itemCount: days.length,
            separatorBuilder: (BuildContext _, int _) =>
                const SizedBox(width: AppSpacing.sm),
            itemBuilder: (BuildContext context, int index) {
              final DateTime day = days[index];
              final String key = dateKeyOf(day);
              return _DayChip(
                day: day,
                width: _chipWidth,
                isToday: index == 0,
                selected: key == widget.selected,
                onTap: () => widget.onSelected(key),
              );
            },
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        TextButton.icon(
          onPressed: _pickFromCalendar,
          icon: const Icon(AppIcons.calendar, size: 18),
          label: const Text('Pick another day'),
        ),
      ],
    );
  }
}

class _DayChip extends StatelessWidget {
  const _DayChip({
    required this.day,
    required this.width,
    required this.isToday,
    required this.selected,
    required this.onTap,
  });

  final DateTime day;
  final double width;
  final bool isToday;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final Color foreground = selected ? scheme.onPrimary : scheme.onSurface;
    final Color muted = selected
        ? scheme.onPrimary.withValues(alpha: 0.85)
        : scheme.onSurfaceVariant;

    return Semantics(
      selected: selected,
      button: true,
      label:
          '${_weekdays[day.weekday - 1]} ${day.day} ${_months[day.month - 1]}'
          '${isToday ? ', today' : ''}',
      excludeSemantics: true,
      onTap: onTap,
      child: PressScale(
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(AppRadius.md),
          child: AnimatedContainer(
            duration: MediaQuery.disableAnimationsOf(context)
                ? Duration.zero
                : AppMotion.fast,
            curve: AppMotion.enter,
            width: width,
            padding: const EdgeInsets.symmetric(vertical: AppSpacing.sm),
            decoration: BoxDecoration(
              color: selected ? scheme.primary : scheme.surface,
              borderRadius: BorderRadius.circular(AppRadius.md),
              border: Border.all(
                color: selected ? scheme.primary : theme.dividerColor,
              ),
            ),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: <Widget>[
                Text(
                  isToday ? 'Today' : _weekdays[day.weekday - 1],
                  style: theme.textTheme.labelSmall?.copyWith(color: muted),
                ),
                const SizedBox(height: 2),
                Text(
                  '${day.day}',
                  style: theme.textTheme.titleMedium?.copyWith(
                    color: foreground,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                Text(
                  _months[day.month - 1],
                  style: theme.textTheme.labelSmall?.copyWith(color: muted),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Which part of the day a slot falls in, for grouping the grid.
enum DayPart {
  morning('Morning', PhosphorIconsLight.sunHorizon),
  afternoon('Afternoon', PhosphorIconsLight.sun),
  evening('Evening', PhosphorIconsLight.moon);

  const DayPart(this.label, this.icon);

  final String label;
  final IconData icon;

  static DayPart of(String hhmm) {
    final (int, int)? clock = parseTimeKey(hhmm);
    final int hour = clock?.$1 ?? 0;
    if (hour < 12) return DayPart.morning;
    if (hour < 17) return DayPart.afternoon;
    return DayPart.evening;
  }
}

/// The free-slot grid for one branch on one date, grouped into morning,
/// afternoon and evening.
///
/// Every time shown here came from `GET /appointments/slots`. None are
/// generated locally — the server is the only thing that knows the branch's
/// hours, its lunch break, its configured per-slot capacity and what is
/// already taken. A client that guessed would offer times that 400 on submit.
class SlotGrid extends ConsumerWidget {
  const SlotGrid({
    super.key,
    required this.branchId,
    required this.date,
    required this.selected,
    required this.onSelected,
    this.excludeTime,
    this.optometristId,
    this.consultationTypeId,
  });

  final String branchId;
  final String date;

  /// Narrows the grid to one optometrist's free times; null means any.
  final String? optometristId;

  /// Leaves only times long enough for this kind of visit.
  final String? consultationTypeId;
  final String? selected;
  final ValueChanged<String> onSelected;

  /// A time to show as already-yours rather than unavailable — the booking's
  /// own current slot when rescheduling. The API excludes it from the taken
  /// count anyway (`takenCounts(excludeId:)`), so it will appear free; this
  /// just labels it honestly.
  final String? excludeTime;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final SlotQuery query = (
      branchId: branchId,
      date: date,
      optometristId: optometristId,
      consultationTypeId: consultationTypeId,
    );
    final AsyncValue<SlotAvailability> async = ref.watch(slotsProvider(query));

    return async.when(
      loading: () => const _SlotSkeleton(),
      error: (Object error, StackTrace _) => Padding(
        padding: const EdgeInsets.symmetric(vertical: AppSpacing.lg),
        child: AppErrorView(
          error: error,
          onRetry: () => ref.invalidate(slotsProvider(query)),
        ),
      ),
      data: (SlotAvailability availability) {
        final String? closed = availability.closedReason;
        if (availability.isEmpty) {
          return Padding(
            padding: const EdgeInsets.symmetric(vertical: AppSpacing.md),
            child: AnimatedEmptyState(
              art: EmptyArt.appointments,
              title: closed != null && closed.isNotEmpty
                  ? 'Closed: $closed'
                  : 'Nothing free that day',
              message: closed != null && closed.isNotEmpty
                  ? 'No appointments that day. Try another date.'
                  : 'The branch is either closed or fully booked. '
                        'Try the next day along.',
            ),
          );
        }

        final Map<DayPart, List<String>> groups = <DayPart, List<String>>{};
        for (final String slot in availability.slots) {
          groups.putIfAbsent(DayPart.of(slot), () => <String>[]).add(slot);
        }

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            for (final DayPart part in DayPart.values)
              if (groups[part] case final List<String> slots)
                Padding(
                  padding: const EdgeInsets.only(bottom: AppSpacing.md),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      _PartHeading(part: part, count: slots.length),
                      const SizedBox(height: AppSpacing.sm),
                      Wrap(
                        spacing: AppSpacing.sm,
                        runSpacing: AppSpacing.sm,
                        children: <Widget>[
                          for (final String slot in slots)
                            _SlotChip(
                              label: slot == excludeTime
                                  ? '${formatSlotLabel(slot)} · now'
                                  : formatSlotLabel(slot),
                              selected: slot == selected,
                              onTap: () => onSelected(slot),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
          ],
        );
      },
    );
  }
}

class _PartHeading extends StatelessWidget {
  const _PartHeading({required this.part, required this.count});

  final DayPart part;
  final int count;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Row(
      children: <Widget>[
        Icon(part.icon, size: 16, color: theme.colorScheme.onSurfaceVariant),
        const SizedBox(width: AppSpacing.xs + 2),
        Text(
          part.label,
          style: theme.textTheme.labelLarge?.copyWith(
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(width: AppSpacing.xs + 2),
        Text(
          '$count free',
          style: theme.textTheme.labelMedium?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
        ),
      ],
    );
  }
}

/// A time chip whose fill and tick animate in when chosen.
class _SlotChip extends StatelessWidget {
  const _SlotChip({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final bool still = MediaQuery.disableAnimationsOf(context);
    final Duration duration = still ? Duration.zero : AppMotion.fast;
    final Widget tick = selected
        ? Padding(
            padding: const EdgeInsets.only(right: AppSpacing.xs),
            child: Icon(AppIcons.check, size: 14, color: scheme.onPrimary),
          )
        : const SizedBox.shrink();
    return Semantics(
      button: true,
      selected: selected,
      child: PressScale(
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(AppRadius.pill),
          child: AnimatedContainer(
            duration: duration,
            curve: AppMotion.enter,
            constraints: const BoxConstraints(minWidth: 96, minHeight: 40),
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
              mainAxisAlignment: MainAxisAlignment.center,
              children: <Widget>[
                // AnimatedSize cannot take a zero duration (it re-lays itself
                // out mid-layout), so reduced motion skips it altogether.
                if (still)
                  tick
                else
                  AnimatedSize(
                    duration: duration,
                    curve: AppMotion.enter,
                    child: tick,
                  ),
                Text(
                  label,
                  style: theme.textTheme.labelLarge?.copyWith(
                    color: selected ? scheme.onPrimary : scheme.onSurface,
                    fontWeight: FontWeight.w600,
                    fontFeatures: const <FontFeature>[
                      FontFeature.tabularFigures(),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _SlotSkeleton extends StatelessWidget {
  const _SlotSkeleton();

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Checking availability',
    liveRegion: true,
    child: Shimmer(
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: AppSpacing.sm),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            const ShimmerBox(width: 120, height: 14),
            const SizedBox(height: AppSpacing.md),
            Wrap(
              spacing: AppSpacing.sm,
              runSpacing: AppSpacing.sm,
              children: <Widget>[
                for (int i = 0; i < 8; i++)
                  const ShimmerBox(
                    width: 96,
                    height: 40,
                    radius: AppRadius.pill,
                  ),
              ],
            ),
          ],
        ),
      ),
    ),
  );
}

/// A one-line reminder that availability moves under you.
class LiveAvailabilityNote extends StatelessWidget {
  const LiveAvailabilityNote({super.key});

  @override
  Widget build(BuildContext context) => const InlineNotice(
    tone: StatusTone.muted,
    icon: AppIcons.refresh,
    message:
        'Times are live and can be taken by someone else while you '
        'decide. We check again the moment you confirm.',
  );
}
