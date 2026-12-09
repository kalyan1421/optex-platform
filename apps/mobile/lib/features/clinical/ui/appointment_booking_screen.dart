import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/models/money.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../data/contact_profile_repository.dart';
import '../domain/appointment.dart';
import '../domain/booking_options.dart';
import '../domain/clinic_branch.dart';
import '../domain/nairobi_time.dart';
import '../state/appointments_providers.dart';
import '../state/booking_options_providers.dart';
import '../state/clinical_providers.dart';
import 'widgets/add_to_calendar_button.dart';
import 'widgets/clinical_chrome.dart';
import 'widgets/health_consent_gate.dart';
import 'widgets/slot_pickers.dart';
import '../../engagement/ui/push_prompt.dart';

/// The booking wizard: branch → service → day → time → confirm.
///
/// Mirrors the storefront's three-step flow but splits "when" into day and
/// time. On a phone a date strip and a slot grid cannot share a screen without
/// one of them becoming unusable, and cramming them together is how customers
/// end up tapping a date and not noticing the times below changed.
class AppointmentBookingScreen extends ConsumerStatefulWidget {
  const AppointmentBookingScreen({super.key, this.initialBranchId});

  /// Branch to preselect (the locator's "Book eye test here"). Ignored when
  /// it is not in the bookable list.
  final String? initialBranchId;

  @override
  ConsumerState<AppointmentBookingScreen> createState() =>
      _AppointmentBookingScreenState();
}

class _AppointmentBookingScreenState
    extends ConsumerState<AppointmentBookingScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      // A finished booking left in the controller would otherwise greet the
      // next visit with somebody's old confirmation screen.
      if (ref.read(bookingControllerProvider).booked != null) {
        ref.read(bookingControllerProvider.notifier).reset();
      }
      _preselectBranch();
    });

    // Pre-fill contact details from the profile.
    //
    // `fireImmediately` is load-bearing, not tidiness: another screen may have
    // already resolved this provider, and a plain listener only fires on
    // *change* — so an already-cached profile would never reach the form and
    // the customer would retype their own name and number.
    ref.listenManual<AsyncValue<ContactProfile>>(contactProfileProvider, (
      AsyncValue<ContactProfile>? _,
      AsyncValue<ContactProfile> next,
    ) {
      final ContactProfile? profile = next.value;
      if (profile == null) return;
      ref
          .read(bookingControllerProvider.notifier)
          .prefill(name: profile.fullName, phone: profile.phone);
    }, fireImmediately: true);

    // In-context push ask, the moment a booking succeeds (once per install).
    ref.listenManual<BookingDraft>(bookingControllerProvider, (
      BookingDraft? previous,
      BookingDraft next,
    ) {
      if (previous?.booked == null && next.booked != null) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) {
            maybeAskForPush(context, ref, PushPromptReason.appointment);
          }
        });
      }
    });
  }

  Future<void> _preselectBranch() async {
    final String? wanted = widget.initialBranchId;
    if (wanted == null || wanted.isEmpty) return;
    try {
      final List<ClinicBranch> branches = await ref.read(
        clinicBranchesProvider.future,
      );
      if (!mounted) return;
      for (final ClinicBranch b in branches) {
        if (b.id == wanted) {
          ref.read(bookingControllerProvider.notifier).selectBranch(b);
          return;
        }
      }
    } catch (_) {
      // The branch step shows its own error and retry; nothing to add here.
    }
  }

  void _close() {
    if (context.canPop()) {
      context.pop();
    } else {
      context.go(Routes.appointments);
    }
  }

  @override
  Widget build(BuildContext context) {
    final BookingDraft draft = ref.watch(bookingControllerProvider);
    final BookingController controller = ref.read(
      bookingControllerProvider.notifier,
    );

    if (draft.booked != null) {
      return _BookedScreen(
        appointment: draft.booked!,
        branch: draft.branch,
        onDone: _close,
        onBookAnother: controller.reset,
      );
    }

    return PopScope(
      // On the first step with nothing under it (opened by link), system back
      // would close the app, so it goes through [_close] instead.
      canPop:
          draft.step == BookingStep.branch &&
          (GoRouter.maybeOf(context)?.canPop() ?? true),
      onPopInvokedWithResult: (bool didPop, Object? _) {
        if (didPop) return;
        if (!controller.back()) _close();
      },
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Book a visit'),
          leading: IconButton(
            icon: Icon(
              draft.step == BookingStep.branch
                  ? Icons.close_rounded
                  : Icons.arrow_back_rounded,
            ),
            onPressed: () {
              if (!controller.back()) _close();
            },
          ),
        ),
        body: SafeArea(
          child: Column(
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.all(AppSpacing.md),
                child: StepProgress(
                  index: draft.step.index,
                  total: BookingStep.values.length,
                  title: draft.step.title,
                ),
              ),
              Expanded(child: _StepBody(draft: draft)),
              _BookingBar(draft: draft),
            ],
          ),
        ),
      ),
    );
  }
}

class _StepBody extends ConsumerWidget {
  const _StepBody({required this.draft});

  final BookingDraft draft;

  @override
  Widget build(BuildContext context, WidgetRef ref) => switch (draft.step) {
    BookingStep.branch => _BranchStep(draft: draft),
    BookingStep.service => _ServiceStep(draft: draft),
    BookingStep.date => _DateStep(draft: draft),
    BookingStep.slot => _SlotStep(draft: draft),
    BookingStep.confirm => _ConfirmStep(draft: draft),
  };
}

// ─── Step 1: branch ──────────────────────────────────────────────────────────

class _BranchStep extends ConsumerWidget {
  const _BranchStep({required this.draft});

  final BookingDraft draft;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<List<ClinicBranch>> async = ref.watch(
      clinicBranchesProvider,
    );
    final BookingController controller = ref.read(
      bookingControllerProvider.notifier,
    );

    return async.when(
      loading: () => const AppLoading(label: 'Finding branches'),
      error: (Object error, StackTrace _) => AppErrorView(
        error: error,
        onRetry: () => ref.invalidate(clinicBranchesProvider),
      ),
      data: (List<ClinicBranch> branches) {
        if (branches.isEmpty) {
          return const AppEmptyState(
            title: 'No branches listed',
            message:
                'We could not load our branches just now. '
                'Please try again shortly.',
            icon: Icons.storefront_outlined,
          );
        }
        return ListView.separated(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
          itemCount: branches.length,
          separatorBuilder: (BuildContext _, int _) =>
              const SizedBox(height: AppSpacing.sm),
          itemBuilder: (BuildContext context, int index) {
            final ClinicBranch branch = branches[index];
            final bool selected = draft.branch?.id == branch.id;
            return _SelectableTile(
              selected: selected,
              icon: Icons.storefront_outlined,
              title: branch.name,
              subtitle: <String?>[
                branch.address,
                branch.hoursSummary,
              ].whereType<String>().join('\n'),
              onTap: () => controller.selectBranch(branch),
            );
          },
        );
      },
    );
  }
}

// ─── Step 2: service ─────────────────────────────────────────────────────────

class _ServiceStep extends ConsumerWidget {
  const _ServiceStep({required this.draft});

  final BookingDraft draft;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final BookingController controller = ref.read(
      bookingControllerProvider.notifier,
    );
    return ListView(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
      children: <Widget>[
        for (final AppointmentType type in AppointmentType.bookable)
          Padding(
            padding: const EdgeInsets.only(bottom: AppSpacing.sm),
            child: _SelectableTile(
              selected: draft.type == type,
              icon: switch (type) {
                AppointmentType.eyeTest => Icons.visibility_outlined,
                AppointmentType.frameFitting => Icons.face_retouching_natural,
                AppointmentType.consultation => Icons.forum_outlined,
                AppointmentType.other => Icons.event_outlined,
              },
              title: type.label,
              subtitle: type.blurb,
              onTap: () => controller.selectType(type),
            ),
          ),
        _ConsultationTypePicker(draft: draft),
        _OptometristPicker(draft: draft),
      ],
    );
  }
}

/// Shown only when the owner has more than one active consultation type; with
/// one (or none, on an older API) there is nothing to choose.
class _ConsultationTypePicker extends ConsumerWidget {
  const _ConsultationTypePicker({required this.draft});

  final BookingDraft draft;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final List<ConsultationTypeOption> types =
        ref.watch(consultationTypesProvider).value ??
        const <ConsultationTypeOption>[];
    if (types.length < 2) return const SizedBox.shrink();
    final BookingController controller = ref.read(
      bookingControllerProvider.notifier,
    );
    final String selectedId = draft.consultationTypeId ?? types.first.id;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        const _PickerHeading('Consultation type'),
        for (final ConsultationTypeOption type in types)
          Padding(
            padding: const EdgeInsets.only(bottom: AppSpacing.sm),
            child: _SelectableTile(
              selected: selectedId == type.id,
              icon: Icons.schedule_outlined,
              title: type.name,
              subtitle: <String>[
                if (type.durationMinutes > 0) '${type.durationMinutes} min',
                if (type.showFee) formatKes(type.feeKes),
              ].join(' · '),
              onTap: () => controller.selectConsultationType(type.id),
            ),
          ),
      ],
    );
  }
}

/// Optional: ask for a particular optometrist at the chosen branch. Hidden
/// when the branch lists none.
class _OptometristPicker extends ConsumerWidget {
  const _OptometristPicker({required this.draft});

  final BookingDraft draft;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final String? branchId = draft.branch?.id;
    if (branchId == null) return const SizedBox.shrink();
    final List<OptometristOption> optometrists =
        ref.watch(branchOptometristsProvider(branchId)).value ??
        const <OptometristOption>[];
    if (optometrists.isEmpty) return const SizedBox.shrink();
    final BookingController controller = ref.read(
      bookingControllerProvider.notifier,
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        const _PickerHeading('Optometrist (optional)'),
        Padding(
          padding: const EdgeInsets.only(bottom: AppSpacing.sm),
          child: _SelectableTile(
            selected: draft.optometristId == null,
            icon: Icons.groups_outlined,
            title: 'Any available',
            subtitle: 'Shows every free time at this branch',
            onTap: () => controller.selectOptometrist(null),
          ),
        ),
        for (final OptometristOption o in optometrists)
          Padding(
            padding: const EdgeInsets.only(bottom: AppSpacing.sm),
            child: _SelectableTile(
              selected: draft.optometristId == o.id,
              icon: Icons.person_outline,
              title: o.name,
              subtitle: 'Only their free times are shown',
              onTap: () => controller.selectOptometrist(o.id),
            ),
          ),
      ],
    );
  }
}

class _PickerHeading extends StatelessWidget {
  const _PickerHeading(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: AppSpacing.md, bottom: AppSpacing.sm),
      child: Text(
        text,
        style: theme.textTheme.titleSmall?.copyWith(
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

// ─── Step 3: date ────────────────────────────────────────────────────────────

class _DateStep extends ConsumerWidget {
  const _DateStep({required this.draft});

  final BookingDraft draft;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final BookingController controller = ref.read(
      bookingControllerProvider.notifier,
    );
    final ThemeData theme = Theme.of(context);

    return ListView(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
      children: <Widget>[
        Text(
          'All times are Nairobi time.',
          style: theme.textTheme.bodySmall?.copyWith(
            color: theme.colorScheme.outline,
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        DateStrip(selected: draft.date, onSelected: controller.selectDate),
      ],
    );
  }
}

// ─── Step 4: slot ────────────────────────────────────────────────────────────

class _SlotStep extends ConsumerWidget {
  const _SlotStep({required this.draft});

  final BookingDraft draft;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ClinicBranch? branch = draft.branch;
    final String? date = draft.date;
    if (branch == null || date == null) return const SizedBox.shrink();

    final BookingController controller = ref.read(
      bookingControllerProvider.notifier,
    );
    final ThemeData theme = Theme.of(context);

    return ListView(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
      children: <Widget>[
        if (draft.error != null) ...<Widget>[
          InlineNotice(message: draft.error!, icon: Icons.event_busy_outlined),
          const SizedBox(height: AppSpacing.md),
        ],
        Text(
          formatLongDate(instantOf(date, '00:00') ?? DateTime.now().toUtc()),
          style: theme.textTheme.titleSmall?.copyWith(
            fontWeight: FontWeight.w700,
          ),
        ),
        Text(
          branch.name,
          style: theme.textTheme.bodySmall?.copyWith(
            color: theme.colorScheme.outline,
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        SlotGrid(
          branchId: branch.id,
          date: date,
          selected: draft.time,
          onSelected: controller.selectTime,
          optometristId: draft.optometristId,
        ),
        const SizedBox(height: AppSpacing.md),
        const LiveAvailabilityNote(),
      ],
    );
  }
}

// ─── Step 5: confirm ─────────────────────────────────────────────────────────

/// Consultation type and optometrist rows for the confirm summary, shown only
/// when there was a real choice to make.
List<Widget> _optionRows(WidgetRef ref, BookingDraft draft) {
  final List<ConsultationTypeOption> types =
      ref.watch(consultationTypesProvider).value ??
      const <ConsultationTypeOption>[];
  final String? branchId = draft.branch?.id;
  final List<OptometristOption> optometrists = branchId == null
      ? const <OptometristOption>[]
      : (ref.watch(branchOptometristsProvider(branchId)).value ??
            const <OptometristOption>[]);
  final ConsultationTypeOption? type = types.isEmpty
      ? null
      : types.firstWhere(
          (ConsultationTypeOption t) => t.id == draft.consultationTypeId,
          orElse: () => types.first,
        );
  String optometristName = 'Any available';
  for (final OptometristOption o in optometrists) {
    if (o.id == draft.optometristId) optometristName = o.name;
  }
  return <Widget>[
    if (types.length > 1 && type != null)
      DetailRow(
        label: 'Consultation',
        value: type.showFee
            ? '${type.name} · ${formatKes(type.feeKes)}'
            : type.name,
        icon: Icons.schedule_outlined,
      ),
    if (optometrists.isNotEmpty)
      DetailRow(
        label: 'Optometrist',
        value: optometristName,
        icon: Icons.person_outline,
      ),
  ];
}

class _ConfirmStep extends ConsumerStatefulWidget {
  const _ConfirmStep({required this.draft});

  final BookingDraft draft;

  @override
  ConsumerState<_ConfirmStep> createState() => _ConfirmStepState();
}

class _ConfirmStepState extends ConsumerState<_ConfirmStep> {
  late final TextEditingController _name = TextEditingController(
    text: widget.draft.contactName,
  );
  late final TextEditingController _phone = TextEditingController(
    text: widget.draft.contactPhone,
  );
  late final TextEditingController _notes = TextEditingController(
    text: widget.draft.notes,
  );

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    _notes.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final BookingDraft draft = widget.draft;
    final BookingController controller = ref.read(
      bookingControllerProvider.notifier,
    );
    final DateTime? instant = draft.instant;

    return ListView(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
      children: <Widget>[
        if (draft.error != null) ...<Widget>[
          InlineNotice(
            message: draft.error!,
            icon: Icons.error_outline_rounded,
          ),
          const SizedBox(height: AppSpacing.md),
        ],
        ClinicalCard(
          title: 'Your visit',
          child: Column(
            children: <Widget>[
              DetailRow(
                label: 'Branch',
                value: draft.branch?.name ?? '—',
                icon: Icons.place_outlined,
              ),
              DetailRow(
                label: 'Service',
                value: draft.type.label,
                icon: Icons.medical_services_outlined,
              ),
              ..._optionRows(ref, draft),
              DetailRow(
                label: 'When',
                value: instant == null
                    ? '—'
                    : '${formatLongDate(instant)}\n'
                          '${formatSlotLabel(draft.time!)} (Nairobi time)',
                icon: Icons.schedule_rounded,
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        Text(
          'Who is coming in?',
          style: theme.textTheme.titleSmall?.copyWith(
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: AppSpacing.xs),
        Text(
          'The branch calls this number to confirm.',
          style: theme.textTheme.bodySmall?.copyWith(
            color: theme.colorScheme.outline,
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        TextField(
          controller: _name,
          textCapitalization: TextCapitalization.words,
          onChanged: controller.setContactName,
          decoration: const InputDecoration(labelText: 'Full name'),
        ),
        const SizedBox(height: AppSpacing.sm),
        TextField(
          controller: _phone,
          keyboardType: TextInputType.phone,
          // The phone pad has no Return key: a tap elsewhere closes it.
          onTapOutside: (_) => FocusManager.instance.primaryFocus?.unfocus(),
          onChanged: controller.setContactPhone,
          decoration: const InputDecoration(
            labelText: 'Phone',
            hintText: '+254700123456',
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        TextField(
          controller: _notes,
          maxLines: 3,
          maxLength: 800,
          onChanged: controller.setNotes,
          decoration: const InputDecoration(
            labelText: 'Anything we should know? (optional)',
            alignLabelWithHint: true,
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        const InlineNotice(
          tone: StatusTone.muted,
          icon: Icons.sms_outlined,
          message:
              'We will text you to confirm. Bring your current glasses '
              'and any prescription you have.',
        ),
        const SizedBox(height: AppSpacing.lg),
      ],
    );
  }
}

// ─── Chrome ──────────────────────────────────────────────────────────────────

class _SelectableTile extends StatelessWidget {
  const _SelectableTile({
    required this.selected,
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });

  final bool selected;
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Card(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(
          color: selected ? theme.colorScheme.primary : theme.dividerColor,
          width: selected ? 1.5 : 1,
        ),
      ),
      child: ListTile(
        onTap: onTap,
        selected: selected,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.md,
          vertical: AppSpacing.sm,
        ),
        leading: Icon(icon, color: theme.colorScheme.primary),
        title: Text(
          title,
          style: theme.textTheme.titleSmall?.copyWith(
            fontWeight: FontWeight.w700,
          ),
        ),
        subtitle: subtitle.isEmpty ? null : Text(subtitle),
        trailing: Icon(
          selected ? Icons.check_circle_rounded : Icons.chevron_right_rounded,
          color: selected ? theme.colorScheme.primary : null,
        ),
      ),
    );
  }
}

class _BookingBar extends ConsumerWidget {
  const _BookingBar({required this.draft});

  final BookingDraft draft;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final BookingController controller = ref.read(
      bookingControllerProvider.notifier,
    );
    final bool last = draft.step == BookingStep.confirm;

    return SizedBox(
      width: double.infinity,
      child: Material(
        elevation: 8,
        color: theme.scaffoldBackgroundColor,
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: SizedBox(
            width: double.infinity,
            child: FilledButton(
              onPressed: !draft.canAdvance
                  ? null
                  : last
                  ? () async {
                      final ScaffoldMessengerState messenger =
                          ScaffoldMessenger.of(context);
                      // Health-data consent, once per consent version.
                      if (!await ensureHealthConsent(context, ref)) return;
                      final bool ok = await controller.submit();
                      if (!ok && context.mounted) {
                        // The controller has already put the reason on screen
                        // and walked the wizard back where it needs to be; the
                        // snack bar is only for the case where the step body is
                        // scrolled past the notice.
                        final String? error = ref
                            .read(bookingControllerProvider)
                            .error;
                        if (error != null) {
                          messenger.showSnackBar(
                            SnackBar(content: Text(error)),
                          );
                        }
                      }
                    }
                  : controller.next,
              child: Text(switch (draft.step) {
                BookingStep.branch => 'Continue',
                BookingStep.service => 'Continue',
                BookingStep.date => 'Continue',
                BookingStep.slot =>
                  draft.time == null
                      ? 'Pick a time'
                      : 'Continue with ${formatSlotLabel(draft.time!)}',
                BookingStep.confirm =>
                  draft.submitting ? 'Booking…' : 'Confirm booking',
              }),
            ),
          ),
        ),
      ),
    );
  }
}

class _BookedScreen extends StatelessWidget {
  const _BookedScreen({
    required this.appointment,
    required this.branch,
    required this.onDone,
    required this.onBookAnother,
  });

  final Appointment appointment;
  final ClinicBranch? branch;
  final VoidCallback onDone;
  final VoidCallback onBookAnother;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: false,
        title: const Text('Booked'),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(AppSpacing.lg),
          children: <Widget>[
            const SizedBox(height: AppSpacing.lg),
            Icon(
              Icons.event_available_rounded,
              size: 64,
              color: theme.colorScheme.primary,
            ),
            const SizedBox(height: AppSpacing.md),
            Text(
              'Your visit is booked',
              textAlign: TextAlign.center,
              style: theme.textTheme.titleLarge?.copyWith(
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: AppSpacing.sm),
            Text(
              'We will confirm by SMS. You can move or cancel it any time '
              'before the day.',
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: theme.colorScheme.outline,
              ),
            ),
            const SizedBox(height: AppSpacing.lg),
            ClinicalCard(
              child: Column(
                children: <Widget>[
                  DetailRow(
                    label: 'Branch',
                    value: branch?.name ?? '—',
                    icon: Icons.place_outlined,
                  ),
                  DetailRow(
                    label: 'Service',
                    value: appointment.type.label,
                    icon: Icons.medical_services_outlined,
                  ),
                  DetailRow(
                    label: 'When',
                    value:
                        '${formatLongDate(appointment.scheduledAt)}\n'
                        '${formatSlotLabel(appointment.timeKey)} (Nairobi time)',
                    icon: Icons.schedule_rounded,
                  ),
                ],
              ),
            ),

            const SizedBox(height: AppSpacing.lg),
            AddToCalendarButton(appointment: appointment, branch: branch),
            const SizedBox(height: AppSpacing.sm),
            FilledButton(onPressed: onDone, child: const Text('Done')),
            const SizedBox(height: AppSpacing.sm),
            OutlinedButton(
              onPressed: onBookAnother,
              child: const Text('Book another visit'),
            ),
          ],
        ),
      ),
    );
  }
}
