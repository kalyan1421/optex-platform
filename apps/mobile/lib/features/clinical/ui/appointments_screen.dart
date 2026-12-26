import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/providers.dart' show OwnValue;
import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/appointment.dart';
import '../domain/clinic_branch.dart';
import '../domain/nairobi_time.dart';
import '../state/appointments_providers.dart';
import 'reschedule_sheet.dart';
import 'widgets/add_to_calendar_button.dart';
import 'widgets/clinical_chrome.dart';
import '../../../core/reloading.dart';

/// The customer's own bookings, upcoming first.
class AppointmentsScreen extends ConsumerWidget {
  const AppointmentsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<List<Appointment>> async = ref.watch(appointmentsProvider);
    final bool hasAny = async.ownValue?.isNotEmpty ?? false;

    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.care),
        title: const Text('My appointments'),
      ),
      bottomNavigationBar: hasAny
          ? StickyActionBar(
              primary: FilledButton.icon(
                onPressed: () => context.push(Routes.appointmentBooking),
                icon: const Icon(PhosphorIconsLight.calendarPlus, size: 18),
                label: const Text('Book a visit'),
              ),
            )
          : null,
      body: Stack(
        children: <Widget>[
          KeptContent<List<Appointment>>(
            value: async,
            builder:
                (BuildContext context, List<Appointment>? all, Object? error) {
                  // Asked again after a booking or a change: "none yet" is the old
                  // answer.
                  if (all == null || (all.isEmpty && async.isLoading)) {
                    return error == null
                        ? const ClinicalListSkeleton(
                            label: 'Loading your appointments',
                          )
                        : AppErrorView(
                            error: error,
                            onRetry: () => ref.invalidate(appointmentsProvider),
                          );
                  }
                  final List<Appointment> upcoming = all
                      .where((Appointment a) => a.isUpcoming)
                      .toList();
                  final List<Appointment> rest =
                      all
                          .where((Appointment a) => !a.isUpcoming)
                          // Past and closed bookings read best newest-first; the API
                          // sorts everything ascending for the upcoming case.
                          .toList()
                        ..sort(
                          (Appointment a, Appointment b) =>
                              b.scheduledAt.compareTo(a.scheduledAt),
                        );

                  int index = 0;
                  return RefreshIndicator(
                    onRefresh: () => pullToRefresh(
                      context,
                      () => ref.refresh(appointmentsProvider.future),
                    ),
                    child: all.isEmpty
                        ? RefreshableEmpty(
                            child: AnimatedEmptyState(
                              art: EmptyArt.appointments,
                              title: 'No appointments yet',
                              message:
                                  'Pick a branch and a time that suits you, and an '
                                  'optometrist will check your eyes.',
                              action: FilledButton.icon(
                                onPressed: () =>
                                    context.push(Routes.appointmentBooking),
                                icon: const Icon(AppIcons.calendar, size: 18),
                                label: const Text('Book an eye test'),
                              ),
                            ),
                          )
                        : ListView(
                            padding: const EdgeInsets.fromLTRB(
                              AppSpacing.md,
                              0,
                              AppSpacing.md,
                              AppSpacing.lg,
                            ),
                            children: <Widget>[
                              if (upcoming.isNotEmpty) ...<Widget>[
                                _SectionHeading(
                                  label: 'Coming up',
                                  count: upcoming.length,
                                ),
                                for (final Appointment appointment in upcoming)
                                  Padding(
                                    padding: const EdgeInsets.only(
                                      bottom: AppSpacing.md,
                                    ),
                                    child: FadeSlideIn(
                                      index: index++,
                                      child: AppointmentCard(
                                        appointment: appointment,
                                      ),
                                    ),
                                  ),
                              ],
                              if (rest.isNotEmpty) ...<Widget>[
                                _SectionHeading(
                                  label: 'Past',
                                  count: rest.length,
                                ),
                                for (final Appointment appointment in rest)
                                  Padding(
                                    padding: const EdgeInsets.only(
                                      bottom: AppSpacing.md,
                                    ),
                                    child: FadeSlideIn(
                                      index: index++,
                                      child: AppointmentCard(
                                        appointment: appointment,
                                      ),
                                    ),
                                  ),
                              ],
                            ],
                          ),
                  );
                },
          ),
          // The visit just moved or cancelled still shows as it was.
          if (hasAny && async.isLoading)
            const Align(
              alignment: Alignment.topCenter,
              child: LinearProgressIndicator(
                minHeight: 2,
                semanticsLabel: 'Updating your appointments',
              ),
            ),
        ],
      ),
    );
  }
}

class _SectionHeading extends StatelessWidget {
  const _SectionHeading({required this.label, required this.count});

  final String label;
  final int count;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(
        top: AppSpacing.lg,
        bottom: AppSpacing.sm + AppSpacing.xs,
      ),
      child: Row(
        children: <Widget>[
          Text(
            label,
            style: theme.textTheme.titleLarge?.copyWith(
              fontWeight: FontWeight.w700,
              fontSize: 20,
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          TagChip(label: '$count'),
        ],
      ),
    );
  }
}

/// One booking: what, where, a date chip and a time chip, its status, and
/// the actions that still apply to it.
class AppointmentCard extends ConsumerWidget {
  const AppointmentCard({super.key, required this.appointment});

  final Appointment appointment;

  StatusTone get _tone => switch (appointment.status) {
    AppointmentStatus.confirmed => StatusTone.positive,
    AppointmentStatus.cancelled => StatusTone.muted,
    AppointmentStatus.completed => StatusTone.muted,
    AppointmentStatus.noShow => StatusTone.muted,
    AppointmentStatus.pending => StatusTone.progress,
    AppointmentStatus.rescheduled => StatusTone.progress,
    AppointmentStatus.unknown => StatusTone.neutral,
  };

  IconData get _typeIcon => switch (appointment.type) {
    AppointmentType.eyeTest => AppIcons.eyeTest,
    AppointmentType.frameFitting => AppIcons.eyeglasses,
    AppointmentType.consultation => PhosphorIconsLight.chatCircleText,
    AppointmentType.other => AppIcons.calendar,
  };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final bool acting = ref.watch(appointmentActionsProvider);
    final String? blocked = appointment.changeBlockedReason;
    final bool faded = !appointment.isUpcoming;

    // Branch names are not on the appointment row, so they are resolved from
    // the branch list. Unresolved is fine — the time is the thing that matters
    // and it never waits on a second request.
    final ClinicBranch? branch = ref
        .watch(clinicBranchesProvider)
        .maybeWhen(
          data: (List<ClinicBranch> branches) => branches
              .where((ClinicBranch b) => b.id == appointment.branchId)
              .firstOrNull,
          orElse: () => null,
        );

    final Widget pill = StatusPill(
      label: appointment.status.label,
      tone: _tone,
    );
    // "Awaiting confirmation" beside the title leaves the branch name a few
    // letters on a small phone or at large text; it goes underneath there.
    final bool tight =
        MediaQuery.sizeOf(context).width < 390 * textGrowth(context);

    return ClinicalCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: scheme.primary.withValues(alpha: faded ? 0.04 : 0.08),
                  borderRadius: BorderRadius.circular(AppRadius.md),
                ),
                child: Icon(
                  _typeIcon,
                  size: 22,
                  color: faded ? scheme.onSurfaceVariant : scheme.primary,
                ),
              ),
              const SizedBox(width: AppSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      appointment.type.label,
                      style: theme.textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (branch != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Row(
                          children: <Widget>[
                            Icon(
                              AppIcons.pin,
                              size: 14,
                              color: scheme.onSurfaceVariant,
                            ),
                            const SizedBox(width: AppSpacing.xs),
                            Expanded(
                              child: Text(
                                branch.name,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: theme.textTheme.bodySmall?.copyWith(
                                  color: scheme.onSurfaceVariant,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    if (tight)
                      Padding(
                        padding: const EdgeInsets.only(top: AppSpacing.sm),
                        child: pill,
                      ),
                  ],
                ),
              ),
              if (!tight) ...<Widget>[
                const SizedBox(width: AppSpacing.sm),
                pill,
              ],
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          Wrap(
            spacing: AppSpacing.sm,
            runSpacing: AppSpacing.sm,
            children: <Widget>[
              InfoChip(
                icon: AppIcons.calendar,
                label: formatDayChip(appointment.scheduledAt),
              ),
              InfoChip(
                icon: AppIcons.clock,
                label: formatSlotLabel(appointment.timeKey),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            // The time shown is always branch time, so say so once rather
            // than let a travelling customer wonder.
            '${appointment.isUpcoming ? formatRelative(appointment.scheduledAt) : formatLongDate(appointment.scheduledAt)}'
            ' · Nairobi time',
            style: theme.textTheme.bodySmall?.copyWith(
              color: scheme.onSurfaceVariant,
            ),
          ),
          if (blocked != null) ...<Widget>[
            const SizedBox(height: AppSpacing.md),
            InlineNotice(tone: StatusTone.muted, message: blocked),
          ],
          if (appointment.canCancel || appointment.canReschedule) ...<Widget>[
            const SizedBox(height: AppSpacing.md),
            const Divider(height: 1),
            const SizedBox(height: AppSpacing.sm),
            ButtonPair(
              minWidth: 136,
              gap: AppSpacing.sm,
              start: OutlinedButton.icon(
                // Shown-but-disabled rather than hidden: a customer looking
                // for "move this" must find out why it is unavailable, not
                // conclude the app cannot do it. The reason is spelled out
                // in the notice directly above.
                onPressed: acting || !appointment.canReschedule
                    ? null
                    : () => openRescheduleSheet(context, appointment),
                icon: const Icon(AppIcons.returns, size: 18),
                label: const Text('Reschedule'),
              ),
              end: TextButton.icon(
                onPressed: acting || !appointment.canCancel
                    ? null
                    : () => _confirmCancel(context, ref),
                icon: const Icon(AppIcons.close, size: 18),
                label: const Text('Cancel'),
                style: TextButton.styleFrom(
                  foregroundColor: scheme.error,
                  minimumSize: const Size(64, AppSpacing.minTapTarget),
                ),
              ),
            ),
          ],
          // Only for a visit still ahead: a past or closed booking in the
          // calendar is noise.
          if (appointment.isUpcoming)
            Align(
              alignment: Alignment.centerLeft,
              child: AddToCalendarButton(
                appointment: appointment,
                branch: branch,
                dense: true,
              ),
            ),
        ],
      ),
    );
  }

  Future<void> _confirmCancel(BuildContext context, WidgetRef ref) async {
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    final bool confirmed = await showChoiceSheet(
      // Root navigator, so the sheet sits above the tab bar.
      Navigator.of(context, rootNavigator: true).context,
      title: 'Cancel this appointment?',
      icon: PhosphorIconsLight.calendarX,
      message:
          'Your ${appointment.type.label.toLowerCase()} on '
          '${formatLongDate(appointment.scheduledAt)} at '
          '${formatSlotLabel(appointment.timeKey)} will be released for '
          'someone else. You can always book again.',
      secondaryLabel: 'Keep it',
      primaryLabel: 'Cancel it',
    );
    if (!confirmed) return;

    final String? error = await ref
        .read(appointmentActionsProvider.notifier)
        .cancel(appointment.id);

    messenger.showSnackBar(
      SnackBar(content: Text(error ?? 'Appointment cancelled.')),
    );
  }
}
