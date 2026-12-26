import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/models/money.dart';
import '../../../core/providers.dart' show OwnValue;
import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../engagement/ui/push_prompt.dart';
import '../../support/open_route.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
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

/// The booking wizard: branch → service → day → time → your details.
///
/// "When" is split into a day and a time. On a phone a date strip and a slot
/// grid cannot share a screen without one of them becoming cramped, and
/// cramming them together is how customers tap a date and miss that the times
/// below changed.
class AppointmentBookingScreen extends ConsumerStatefulWidget {
  const AppointmentBookingScreen({super.key, this.initialBranchId});

  /// Branch to preselect (the locator's "Book an eye test here"). Ignored
  /// when it is not in the bookable list.
  final String? initialBranchId;

  @override
  ConsumerState<AppointmentBookingScreen> createState() =>
      _AppointmentBookingScreenState();
}

class _AppointmentBookingScreenState
    extends ConsumerState<AppointmentBookingScreen> {
  /// Which way the last step change went, so the next step slides in from
  /// the right side.
  bool _forward = true;
  BookingStep? _lastStep;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      // A finished booking left in the controller would otherwise greet the
      // next visit with somebody's old confirmation screen, and an error with
      // last time's.
      ref.read(bookingControllerProvider.notifier).reopen();
      _preselectBranch();
    });

    // Pre-fill contact details from the profile.
    //
    // `fireImmediately` is load-bearing, not tidiness: another screen may have
    // already resolved this provider, and a plain listener only fires on
    // *change* — so an already-cached profile would never reach the form and
    // the customer would retype their own name and number. The write is
    // deferred a microtask because an immediate fire lands inside initState,
    // and Riverpod refuses a provider change while the tree is building.
    ref.listenManual<AsyncValue<ContactProfile>>(contactProfileProvider, (
      AsyncValue<ContactProfile>? _,
      AsyncValue<ContactProfile> next,
    ) {
      final ContactProfile? profile = next.ownValue;
      if (profile == null) return;
      Future<void>.microtask(() {
        if (!mounted) return;
        ref
            .read(bookingControllerProvider.notifier)
            .prefill(name: profile.fullName, phone: profile.phone);
      });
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
    } else if (!returnFromDetour(GoRouter.of(context))) {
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

    final BookingStep? last = _lastStep;
    if (last != null && last != draft.step) {
      _forward = draft.step.index > last.index;
    }
    _lastStep = draft.step;
    final bool still = MediaQuery.disableAnimationsOf(context);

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
            tooltip: draft.step == BookingStep.branch ? 'Close' : 'Back',
            icon: Icon(
              draft.step == BookingStep.branch ? AppIcons.close : AppIcons.back,
            ),
            onPressed: () {
              if (!controller.back()) _close();
            },
          ),
        ),
        bottomNavigationBar: _BookingBar(draft: draft),
        body: Column(
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.md,
                AppSpacing.sm,
                AppSpacing.md,
                AppSpacing.md,
              ),
              child: StepProgress(
                index: draft.step.index,
                total: BookingStep.values.length,
                title: draft.step.title,
                blurb: _blurbFor(draft.step),
              ),
            ),
            Expanded(
              child: AnimatedSwitcher(
                duration: still ? Duration.zero : AppMotion.medium,
                switchInCurve: AppMotion.enter,
                switchOutCurve: AppMotion.exit,
                transitionBuilder: (Widget child, Animation<double> animation) {
                  final bool incoming =
                      child.key == ValueKey<BookingStep>(draft.step);
                  final double from = (_forward == incoming) ? 0.08 : -0.08;
                  return FadeTransition(
                    opacity: animation,
                    child: SlideTransition(
                      position: Tween<Offset>(
                        begin: Offset(from, 0),
                        end: Offset.zero,
                      ).animate(animation),
                      child: child,
                    ),
                  );
                },
                layoutBuilder: (Widget? current, List<Widget> previous) =>
                    Stack(
                      alignment: Alignment.topCenter,
                      children: <Widget>[...previous, ?current],
                    ),
                child: KeyedSubtree(
                  key: ValueKey<BookingStep>(draft.step),
                  child: _StepBody(draft: draft),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  static String? _blurbFor(BookingStep step) => switch (step) {
    BookingStep.branch => 'Choose the branch you would like to visit.',
    BookingStep.service => null,
    BookingStep.date => 'All times are Nairobi time.',
    BookingStep.slot => null,
    BookingStep.confirm => null,
  };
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

/// What has been chosen so far, as small chips at the top of a step — so a
/// customer three steps in can still see which branch they picked.
class _ChosenSoFar extends StatelessWidget {
  const _ChosenSoFar({required this.draft, this.showDay = false});

  final BookingDraft draft;
  final bool showDay;

  @override
  Widget build(BuildContext context) {
    final DateTime? day = draft.date == null
        ? null
        : instantOf(draft.date!, '12:00');
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.md),
      child: Wrap(
        spacing: AppSpacing.sm,
        runSpacing: AppSpacing.sm,
        children: <Widget>[
          if (draft.branch != null)
            InfoChip(icon: AppIcons.branches, label: draft.branch!.name),
          if (showDay && day != null)
            InfoChip(icon: AppIcons.calendar, label: formatDayChip(day)),
        ],
      ),
    );
  }
}

// ─── Step 1: branch ──────────────────────────────────────────────────────────

class _BranchStep extends ConsumerStatefulWidget {
  const _BranchStep({required this.draft});

  final BookingDraft draft;

  @override
  ConsumerState<_BranchStep> createState() => _BranchStepState();
}

class _BranchStepState extends ConsumerState<_BranchStep> {
  String _query = '';

  bool _matches(ClinicBranch b) {
    final String q = _query.trim().toLowerCase();
    if (q.isEmpty) return true;
    return b.name.toLowerCase().contains(q) ||
        (b.address?.toLowerCase().contains(q) ?? false);
  }

  @override
  Widget build(BuildContext context) {
    final AsyncValue<List<ClinicBranch>> async = ref.watch(
      clinicBranchesProvider,
    );
    final BookingController controller = ref.read(
      bookingControllerProvider.notifier,
    );

    return async.when(
      loading: () => const ClinicalListSkeleton(
        count: 4,
        cardHeight: 84,
        label: 'Finding branches',
      ),
      error: (Object error, StackTrace _) => AppErrorView(
        error: error,
        onRetry: () => ref.invalidate(clinicBranchesProvider),
      ),
      data: (List<ClinicBranch> branches) {
        if (branches.isEmpty) {
          return AnimatedEmptyState(
            art: EmptyArt.branches,
            title: 'No branches listed',
            message:
                'We could not load our branches just now. '
                'Please try again shortly.',
            action: OutlinedButton(
              onPressed: () => ref.invalidate(clinicBranchesProvider),
              child: const Text('Try again'),
            ),
          );
        }
        final List<ClinicBranch> shown = branches.where(_matches).toList();
        return ListView(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            0,
            AppSpacing.md,
            AppSpacing.lg,
          ),
          children: <Widget>[
            if (branches.length > 5) ...<Widget>[
              TextField(
                onChanged: (String v) => setState(() => _query = v),
                textInputAction: TextInputAction.search,
                decoration: const InputDecoration(
                  hintText: 'Search by branch or street',
                  prefixIcon: Icon(AppIcons.search, size: 20),
                ),
              ),
              const SizedBox(height: AppSpacing.md),
            ],
            if (shown.isEmpty)
              const Padding(
                padding: EdgeInsets.only(top: AppSpacing.lg),
                child: AnimatedEmptyState(
                  art: EmptyArt.search,
                  title: 'No branch matches that',
                  message: 'Try a town or a street name.',
                ),
              ),
            for (final ClinicBranch branch in shown)
              Padding(
                padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                child: SelectableTile(
                  selected: widget.draft.branch?.id == branch.id,
                  icon: AppIcons.branches,
                  title: branch.name,
                  subtitle: <String?>[
                    branch.address,
                    branch.hoursSummary,
                  ].whereType<String>().join('\n'),
                  onTap: () => controller.selectBranch(branch),
                ),
              ),
          ],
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
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        0,
        AppSpacing.md,
        AppSpacing.lg,
      ),
      children: <Widget>[
        _ChosenSoFar(draft: draft),
        for (final AppointmentType type in AppointmentType.bookable)
          Padding(
            padding: const EdgeInsets.only(bottom: AppSpacing.sm),
            child: SelectableTile(
              selected: draft.type == type,
              icon: switch (type) {
                AppointmentType.eyeTest => AppIcons.eyeTest,
                AppointmentType.frameFitting => AppIcons.eyeglasses,
                AppointmentType.consultation =>
                  PhosphorIconsLight.chatCircleText,
                AppointmentType.other => AppIcons.calendar,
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

/// Stands in for an optional picker whose choices are not here: a short
/// loading bar, or what is missing and a way to ask again.
class _OptionsPending extends StatelessWidget {
  const _OptionsPending({
    required this.options,
    required this.message,
    required this.onRetry,
  });

  final AsyncValue<Object?> options;
  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: AppSpacing.md),
    child: options.isLoading
        ? Semantics(
            label: 'Loading choices',
            child: const LinearProgressIndicator(minHeight: 2),
          )
        : InlineNotice(
            message: message,
            icon: AppIcons.warning,
            action: TextButton(
              onPressed: onRetry,
              child: const Text('Try again'),
            ),
          ),
  );
}

/// Shown only when the owner has more than one active consultation type; with
/// one (or none, on an older API) there is nothing to choose.
class _ConsultationTypePicker extends ConsumerWidget {
  const _ConsultationTypePicker({required this.draft});

  final BookingDraft draft;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<List<ConsultationTypeOption>> options = ref.watch(
      consultationTypesProvider,
    );
    final List<ConsultationTypeOption>? types = options.value;
    if (types == null) {
      return _OptionsPending(
        options: options,
        message:
            'The kinds of visit and their fees did not load. You can still '
            'book, and choose at the branch.',
        onRetry: () => ref.invalidate(consultationTypesProvider),
      );
    }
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
            child: SelectableTile(
              selected: selectedId == type.id,
              icon: AppIcons.clock,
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
    final AsyncValue<List<OptometristOption>> options = ref.watch(
      branchOptometristsProvider(branchId),
    );
    final List<OptometristOption>? optometrists = options.value;
    if (optometrists == null) {
      return _OptionsPending(
        options: options,
        message:
            'The list of optometrists did not load. You can still book, and '
            'the branch will choose one for you.',
        onRetry: () => ref.invalidate(branchOptometristsProvider(branchId)),
      );
    }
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
          child: SelectableTile(
            selected: draft.optometristId == null,
            icon: PhosphorIconsLight.usersThree,
            title: 'Any available',
            subtitle: 'Shows every free time at this branch',
            onTap: () => controller.selectOptometrist(null),
          ),
        ),
        for (final OptometristOption o in optometrists)
          Padding(
            padding: const EdgeInsets.only(bottom: AppSpacing.sm),
            child: SelectableTile(
              selected: draft.optometristId == o.id,
              icon: AppIcons.user,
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

// ─── Step 3: day ─────────────────────────────────────────────────────────────

class _DateStep extends ConsumerWidget {
  const _DateStep({required this.draft});

  final BookingDraft draft;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final BookingController controller = ref.read(
      bookingControllerProvider.notifier,
    );
    return ListView(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        0,
        AppSpacing.md,
        AppSpacing.lg,
      ),
      children: <Widget>[
        _ChosenSoFar(draft: draft),
        DateStrip(selected: draft.date, onSelected: controller.selectDate),
      ],
    );
  }
}

// ─── Step 4: time ────────────────────────────────────────────────────────────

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

    return ListView(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        0,
        AppSpacing.md,
        AppSpacing.lg,
      ),
      children: <Widget>[
        if (draft.error != null) ...<Widget>[
          InlineNotice(
            message: draft.error!,
            icon: PhosphorIconsLight.calendarX,
          ),
          const SizedBox(height: AppSpacing.md),
        ],
        _ChosenSoFar(draft: draft, showDay: true),
        SlotGrid(
          branchId: branch.id,
          date: date,
          selected: draft.time,
          onSelected: controller.selectTime,
          optometristId: draft.optometristId,
          consultationTypeId: effectiveConsultationTypeId(
            draft,
            ref.watch(consultationTypesProvider).value,
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        const LiveAvailabilityNote(),
      ],
    );
  }
}

// ─── Step 5: your details ────────────────────────────────────────────────────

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
      DetailRow(label: 'Consultation', value: type.name, icon: AppIcons.clock),
    if (optometrists.isNotEmpty)
      DetailRow(
        label: 'Optometrist',
        value: optometristName,
        icon: AppIcons.user,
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
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        0,
        AppSpacing.md,
        AppSpacing.lg,
      ),
      children: <Widget>[
        if (draft.error != null) ...<Widget>[
          InlineNotice(message: draft.error!, icon: AppIcons.warning),
          const SizedBox(height: AppSpacing.md),
        ],
        ClinicalCard(
          title: 'Your visit',
          trailing: TextButton(
            onPressed: () => controller.goTo(BookingStep.branch),
            child: const Text('Change'),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              if (instant != null) ...<Widget>[
                Wrap(
                  spacing: AppSpacing.sm,
                  runSpacing: AppSpacing.sm,
                  children: <Widget>[
                    InfoChip(
                      icon: AppIcons.calendar,
                      label: formatDayChip(instant),
                    ),
                    InfoChip(
                      icon: AppIcons.clock,
                      label: formatSlotLabel(draft.time!),
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.sm),
              ],
              DetailRow(
                label: 'Branch',
                value: draft.branch?.name ?? '—',
                icon: AppIcons.pin,
              ),
              DetailRow(
                label: 'Service',
                value: draft.type.label,
                icon: AppIcons.eyeTest,
              ),
              ..._optionRows(ref, draft),
              DetailRow(
                label: 'When',
                value: instant == null
                    ? '—'
                    : '${formatLongDate(instant)}, Nairobi time',
                icon: AppIcons.clock,
              ),
              DetailRow(
                label: 'Payment',
                value: _paymentLabel(ref, draft),
                icon: AppIcons.wallet,
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.lg),
        Text(
          'Who is coming in?',
          style: theme.textTheme.titleMedium?.copyWith(
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: AppSpacing.xs),
        Text(
          'The branch calls this number to confirm.',
          style: theme.textTheme.bodySmall?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        TextField(
          controller: _name,
          textCapitalization: TextCapitalization.words,
          onChanged: controller.setContactName,
          decoration: InputDecoration(
            labelText: 'Full name',
            prefixIcon: const Icon(AppIcons.user, size: 20),
            errorText: draft.contactChecked ? draft.nameProblem : null,
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        TextField(
          controller: _phone,
          keyboardType: TextInputType.phone,
          // The phone pad has no Return key: a tap elsewhere closes it.
          onTapOutside: (_) => FocusManager.instance.primaryFocus?.unfocus(),
          onChanged: controller.setContactPhone,
          decoration: InputDecoration(
            labelText: 'Phone',
            hintText: '0712345678',
            prefixIcon: const Icon(AppIcons.phone, size: 20),
            errorText: draft.contactChecked ? draft.phoneProblem : null,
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
        const SizedBox(height: AppSpacing.sm),
        const InlineNotice(
          tone: StatusTone.muted,
          icon: AppIcons.chat,
          message:
              'We will text you to confirm. Nothing is paid now: the eye '
              'test is paid at the branch. Bring your current glasses and '
              'any prescription you have.',
        ),
      ],
    );
  }
}

// ─── Chrome ──────────────────────────────────────────────────────────────────

class _BookingBar extends ConsumerStatefulWidget {
  const _BookingBar({required this.draft});

  final BookingDraft draft;

  @override
  ConsumerState<_BookingBar> createState() => _BookingBarState();
}

class _BookingBarState extends ConsumerState<_BookingBar> {
  /// Covers the consent check as well as the booking itself. The check asks
  /// the server first, and a second tap in that gap would book twice.
  bool _confirming = false;

  Future<void> _confirm() async {
    if (_confirming) return;
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    if (!ref.read(bookingControllerProvider.notifier).checkContact()) {
      messenger.showSnackBar(
        const SnackBar(
          // Short: it sits over the button that is needed next.
          duration: Duration(seconds: 2),
          content: Text('Please check the details marked in red.'),
        ),
      );
      return;
    }
    setState(() => _confirming = true);
    try {
      // Health-data consent, once per consent version.
      if (!await ensureHealthConsent(context, ref)) return;
      if (!mounted) return;
      final bool ok = await ref
          .read(bookingControllerProvider.notifier)
          .submit();
      if (ok || !mounted) return;
      // The controller has already put the reason on screen and walked the
      // wizard back where it needs to be; the snack bar is only for when the
      // step body is scrolled past the notice.
      final String? error = ref.read(bookingControllerProvider).error;
      if (error != null) {
        messenger.showSnackBar(SnackBar(content: Text(error)));
      }
    } finally {
      if (mounted) setState(() => _confirming = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final BookingDraft draft = widget.draft;
    final bool busy = _confirming || draft.submitting;
    final BookingController controller = ref.read(
      bookingControllerProvider.notifier,
    );
    final bool last = draft.step == BookingStep.confirm;

    return StickyActionBar(
      primary: FilledButton(
        onPressed: !draft.canAdvance || busy
            ? null
            : last
            ? _confirm
            : controller.next,
        child: Text(switch (draft.step) {
          BookingStep.branch =>
            draft.branch == null ? 'Choose a branch' : 'Continue',
          BookingStep.service => 'Continue',
          BookingStep.date => draft.date == null ? 'Pick a day' : 'Continue',
          BookingStep.slot =>
            draft.time == null
                ? 'Pick a time'
                : 'Continue with ${formatSlotLabel(draft.time!)}',
          BookingStep.confirm => busy ? 'Booking…' : 'Confirm booking',
        }),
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
      bottomNavigationBar: StickyActionBar(
        secondary: OutlinedButton(
          onPressed: onBookAnother,
          child: const Text('Book another'),
        ),
        primary: FilledButton(onPressed: onDone, child: const Text('Done')),
      ),
      body: ListView(
        padding: const EdgeInsets.all(AppSpacing.lg),
        children: <Widget>[
          const SizedBox(height: AppSpacing.md),
          const Center(child: _BookedBadge()),
          const SizedBox(height: AppSpacing.lg),
          FadeSlideIn(
            child: Text(
              'Your visit is booked',
              textAlign: TextAlign.center,
              style: theme.textTheme.headlineSmall?.copyWith(
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          FadeSlideIn(
            index: 1,
            child: Text(
              'We will confirm by SMS. You can move or cancel it any time '
              'before the day.',
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ),
          const SizedBox(height: AppSpacing.lg),
          FadeSlideIn(
            index: 2,
            child: ClinicalCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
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
                  DetailRow(
                    label: 'Branch',
                    value: branch?.name ?? '—',
                    icon: AppIcons.pin,
                  ),
                  DetailRow(
                    label: 'Service',
                    value: appointment.type.label,
                    icon: AppIcons.eyeTest,
                  ),
                  DetailRow(
                    label: 'When',
                    value:
                        '${formatLongDate(appointment.scheduledAt)}, '
                        'Nairobi time',
                    icon: AppIcons.clock,
                  ),
                  const DetailRow(
                    label: 'Payment',
                    value: 'At the branch, on the day',
                    icon: AppIcons.wallet,
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          FadeSlideIn(
            index: 3,
            child: AddToCalendarButton(
              appointment: appointment,
              branch: branch,
            ),
          ),
        ],
      ),
    );
  }
}

/// A tick in a ring that pops in once. Appears at rest with reduced motion.
class _BookedBadge extends StatelessWidget {
  const _BookedBadge();

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final bool still = MediaQuery.disableAnimationsOf(context);
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(begin: still ? 1 : 0.6, end: 1),
      duration: still ? Duration.zero : AppMotion.slow,
      curve: AppMotion.emphasized,
      builder: (BuildContext context, double t, Widget? child) =>
          Transform.scale(scale: t, child: child),
      child: Container(
        width: 96,
        height: 96,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: scheme.primary.withValues(alpha: 0.08),
        ),
        child: Center(
          child: Container(
            width: 64,
            height: 64,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: scheme.primary,
            ),
            child: Icon(
              PhosphorIconsLight.calendarCheck,
              size: 32,
              color: scheme.onPrimary,
            ),
          ),
        ),
      ),
    );
  }
}

/// "Paid at the branch", with the chosen consultation type's fee when admin
/// has set one. The eye test is not free (owner, 2026-12-10).
String _paymentLabel(WidgetRef ref, BookingDraft draft) {
  final List<ConsultationTypeOption> types =
      ref.watch(consultationTypesProvider).value ??
      const <ConsultationTypeOption>[];
  if (types.isEmpty) return 'Paid at the branch';
  final ConsultationTypeOption type = types.firstWhere(
    (ConsultationTypeOption t) => t.id == draft.consultationTypeId,
    orElse: () => types.first,
  );
  return type.paymentLabel;
}
