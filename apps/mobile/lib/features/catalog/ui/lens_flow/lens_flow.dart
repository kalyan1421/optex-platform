import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/providers.dart' show OwnValue;
import '../../../../core/router/routes.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../core/widgets/async_views.dart';
import '../../../support/open_route.dart';
import '../../../support/sign_in_first.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/lens_option.dart';
import '../../domain/product.dart';
import '../../state/lens_providers.dart';
import 'lens_flow_widgets.dart';
import 'lens_step.dart';
import 'lens_stepper.dart';
import 'manual_power_screen.dart';
import 'power_step.dart';
import 'power_type_step.dart';

/// Opens the lens chooser for [product] full screen and resolves to the
/// customer's choice, or null if they leave without one.
///
/// This is the one entry point the product page and the bag use. Three steps:
/// the lens type, coatings for it, and — only for lenses made to a
/// prescription — how the customer will give their power. "Frame only"
/// resolves at once.
///
/// When the customer chose to book an eye test, the choice resolves as "send
/// the prescription later" and, once the flow has closed, a sheet offers the
/// booking screen.
Future<LensChoice?> showLensFlow(
  BuildContext context, {
  required Product product,
  LensChoice? initial,
}) async {
  // The root navigator, so the flow covers the tab bar when it is opened
  // from a page inside a tab.
  final LensFlowResult? result =
      await Navigator.of(context, rootNavigator: true).push<LensFlowResult>(
        MaterialPageRoute<LensFlowResult>(
          fullscreenDialog: true,
          builder: (BuildContext context) =>
              LensFlowScreen(product: product, initial: initial),
        ),
      );
  if (result == null) return null;
  if (result.bookEyeTest && context.mounted) _offerEyeTest(context);
  return result.choice;
}

/// After the flow: offer to book the eye test now. Not awaited, so the
/// caller can add the lenses to the bag meanwhile.
void _offerEyeTest(BuildContext context) {
  final GoRouter? router = GoRouter.maybeOf(context);
  if (router == null) return;
  WidgetsBinding.instance.addPostFrameCallback((_) async {
    if (!context.mounted) return;
    final bool book = await showChoiceSheet(
      context,
      title: 'Book your eye test',
      message:
          'Your lenses are made once we have your prescription. Pick a '
          'branch and a time for your eye test now, or book it later '
          'from the Eye test tab.',
      secondaryLabel: 'Later',
      primaryLabel: 'Book now',
      icon: PhosphorIconsLight.calendarPlus,
    );
    // From the bag this has to switch to the Eye test tab, see openRoute.
    if (book && context.mounted) openRouteOn(router, Routes.appointmentBooking);
  });
}

/// What [LensFlowScreen] pops with.
class LensFlowResult {
  const LensFlowResult(this.choice, {this.bookEyeTest = false});

  final LensChoice choice;

  /// The customer picked "Book an eye test".
  final bool bookEyeTest;
}

/// The lens flow itself. Prefer [showLensFlow]; this is public for tests.
class LensFlowScreen extends ConsumerStatefulWidget {
  const LensFlowScreen({super.key, required this.product, this.initial});

  final Product product;
  final LensChoice? initial;

  @override
  ConsumerState<LensFlowScreen> createState() => _LensFlowScreenState();
}

class _LensFlowScreenState extends ConsumerState<LensFlowScreen> {
  static const int _typeStep = 0;
  static const int _lensStep = 1;
  static const int _powerStep = 2;
  static const List<String> _labels = <String>[
    'Power type',
    'Lens',
    'Your power',
  ];

  int _step = _typeStep;
  bool _forward = true;
  bool _seeded = false;
  bool _prescriptionSeeded = false;

  LensOption? _vision;
  List<LensOption> _coatings = const <LensOption>[];
  PowerMode? _mode;
  String? _rxId;
  SavedPrescriptionRef? _rx;

  @override
  void initState() {
    super.initState();
    // Read again each time: one may have been sent, checked or issued since.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) ref.invalidate(lensPrescriptionsProvider);
    });
  }

  /// Selects the prescription the customer came here to use, once the list
  /// it is in has loaded. A choice they already made wins.
  void _seedPrescription() {
    if (_prescriptionSeeded) return;
    final String? wanted = ref.watch(chosenPrescriptionProvider);
    if (wanted == null || _mode != null) return;
    final SavedPrescriptionRef? rx = ref
        .watch(lensPrescriptionsProvider)
        .ownValue
        ?.where((SavedPrescriptionRef p) => p.id == wanted)
        .firstOrNull;
    if (rx == null) return;
    _prescriptionSeeded = true;
    _mode = PowerMode.saved;
    _rxId = rx.id;
    _rx = rx;
  }

  /// Starts on the customer's previous choice (changing lenses in the bag),
  /// re-read from the live option list so prices are current. Options that
  /// have since been switched off are dropped.
  void _seed(List<LensOption> options) {
    if (_seeded) return;
    _seeded = true;
    final LensChoice? initial = widget.initial;
    if (initial == null) return;
    final LensOption? vision = options
        .where((LensOption o) => o.isVision && o.id == initial.vision.id)
        .firstOrNull;
    if (vision == null) return;
    final Set<String> coatingIds = initial.coatings
        .map((LensOption c) => c.id)
        .toSet();
    _vision = vision;
    _coatings = <LensOption>[
      for (final LensOption o in options)
        if (o.isCoating && coatingIds.contains(o.id)) o,
    ];
    if (initial.prescriptionId != null) {
      _mode = PowerMode.saved;
      _rxId = initial.prescriptionId;
      _rx = initial.prescription;
    } else if (initial.prescriptionLater) {
      _mode = PowerMode.later;
    }
  }

  bool get _needsPower => _vision?.requiresPrescription ?? true;

  LensChoice _choice() {
    final LensOption vision = _vision!;
    if (!vision.requiresPrescription) {
      return LensChoice(
        vision: vision,
        coatings: vision.isFrameOnly ? const <LensOption>[] : _coatings,
      );
    }
    final bool saved = _mode == PowerMode.saved && _rxId != null;
    final SavedPrescriptionRef? rx = saved
        ? (_rx ??
              ref
                  .read(lensPrescriptionsProvider)
                  .ownValue
                  ?.where((SavedPrescriptionRef p) => p.id == _rxId)
                  .firstOrNull)
        : null;
    return LensChoice(
      vision: vision,
      coatings: _coatings,
      prescriptionId: saved ? _rxId : null,
      prescription: rx,
      prescriptionLater: _mode == PowerMode.later || _mode == PowerMode.eyeTest,
    );
  }

  void _go(int step) => setState(() {
    _forward = step > _step;
    _step = step;
  });

  void _finish() {
    final LensChoice choice = _choice();
    if (choice.prescriptionId != null) {
      ref.read(chosenPrescriptionProvider.notifier).clear();
    }
    Navigator.of(context).pop(
      LensFlowResult(
        choice,
        bookEyeTest:
            choice.vision.requiresPrescription && _mode == PowerMode.eyeTest,
      ),
    );
  }

  void _pickVision(LensOption vision, List<LensOption> coatings) {
    setState(() {
      _vision = vision;
      if (vision.isFrameOnly) _coatings = const <LensOption>[];
    });
    if (vision.isFrameOnly) {
      _finish();
    } else if (coatings.isNotEmpty) {
      _go(_lensStep);
    } else if (vision.requiresPrescription) {
      _go(_powerStep);
    } else {
      _finish();
    }
  }

  void _toggleCoating(LensOption coating) => setState(() {
    final bool on = _coatings.any((LensOption c) => c.id == coating.id);
    _coatings = on
        ? _coatings.where((LensOption c) => c.id != coating.id).toList()
        : <LensOption>[..._coatings, coating];
  });

  void _selectSaved(SavedPrescriptionRef rx) => setState(() {
    _before = null;
    _mode = PowerMode.saved;
    _rxId = rx.id;
    _rx = rx;
  });

  Future<void> _typeIn() async {
    final SavedPrescriptionRef? saved = await Navigator.of(context)
        .push<SavedPrescriptionRef>(
          MaterialPageRoute<SavedPrescriptionRef>(
            builder: (BuildContext context) => ManualPowerScreen(
              productName: widget.product.name,
              lensName: _vision?.name ?? 'Prescription',
            ),
          ),
        );
    if (saved == null || !mounted) return;
    ref.invalidate(lensPrescriptionsProvider);
    _selectSaved(saved);
  }

  /// Opens the upload screen, then refreshes the list and picks the new
  /// upload if one was sent.
  ///
  /// Sending goes on in the background, so the photo may arrive some time
  /// after they are back: [_pickArrival] waits for it.
  Future<void> _upload() async {
    final GoRouter? router = GoRouter.maybeOf(context);
    if (router == null) return;
    // Null when the list has not loaded: then an old prescription cannot be
    // told from the new one, and none is picked for them.
    _before = ref
        .read(lensPrescriptionsProvider)
        .ownValue
        ?.map((SavedPrescriptionRef p) => p.id)
        .toSet();
    await router.push<Object?>(Routes.prescriptionUpload);
    if (mounted) ref.invalidate(lensPrescriptionsProvider);
  }

  void _chooseMode(PowerMode mode) => setState(() {
    _before = null;
    _mode = mode;
  });

  /// The prescriptions there were before a photo was uploaded, until the new
  /// one is in the list or the customer has chosen something else.
  Set<String>? _before;

  void _pickArrival(List<SavedPrescriptionRef>? list) {
    final Set<String>? before = _before;
    if (before == null || list == null) return;
    final SavedPrescriptionRef? fresh = list
        .where((SavedPrescriptionRef p) => !before.contains(p.id))
        .firstOrNull;
    if (fresh != null) _selectSaved(fresh);
  }

  /// Back on the first step closes the flow; later steps ask first.
  Future<void> _back() async {
    if (_step == _typeStep) {
      Navigator.of(context).pop();
      return;
    }
    final bool leave = await showChoiceSheet(
      context,
      title: 'Leave without your lenses?',
      message: "You'll lose the choices you've made so far.",
      secondaryLabel: 'Keep choosing',
      primaryLabel: 'Leave',
      icon: AppIcons.eyeglasses,
    );
    if (leave && mounted) Navigator.of(context).pop();
  }

  /// A step with nothing to choose shows as skipped: no coatings on sale,
  /// or a lens type made without a prescription.
  List<LensStepState> _states({required bool hasCoatings}) => <LensStepState>[
    _step == _typeStep ? LensStepState.current : LensStepState.done,
    switch (_step) {
      _ when !hasCoatings => LensStepState.skipped,
      _lensStep => LensStepState.current,
      _powerStep => LensStepState.done,
      _ => LensStepState.upcoming,
    },
    switch (_step) {
      _ when !_needsPower => LensStepState.skipped,
      _powerStep => LensStepState.current,
      _ => LensStepState.upcoming,
    },
  ];

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final AsyncValue<List<LensOption>> options = ref.watch(lensOptionsProvider);
    final List<LensOption> all = options.value ?? const <LensOption>[];
    if (options.hasValue) _seed(all);
    _seedPrescription();
    ref.listen<AsyncValue<List<SavedPrescriptionRef>>>(
      lensPrescriptionsProvider,
      (_, AsyncValue<List<SavedPrescriptionRef>> next) =>
          _pickArrival(next.ownValue),
    );
    final List<LensOption> visions = all
        .where((LensOption o) => o.isVision)
        .toList();
    final List<LensOption> coatings = all
        .where((LensOption o) => o.isCoating)
        .toList();

    return PopScope(
      canPop: _step == _typeStep,
      onPopInvokedWithResult: (bool didPop, Object? _) {
        if (!didPop) _back();
      },
      child: Scaffold(
        appBar: AppBar(
          leading: IconButton(
            tooltip: 'Back',
            icon: const Icon(AppIcons.back),
            onPressed: _back,
          ),
          titleSpacing: 0,
          title: Padding(
            padding: const EdgeInsets.only(right: AppSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                const Text('Choose your lenses'),
                Text(
                  widget.product.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
          bottom: PreferredSize(
            preferredSize: const Size.fromHeight(_stepperHeight),
            child: LensStepper(
              labels: _labels,
              states: _states(
                hasCoatings: !options.hasValue || coatings.isNotEmpty,
              ),
              onStepTap: (int i) {
                if (i == _lensStep && coatings.isEmpty) return;
                _go(i);
              },
            ),
          ),
        ),
        body: options.when(
          skipLoadingOnRefresh: true,
          loading: () => const _OptionsSkeleton(),
          error: (Object e, _) => AppErrorView(
            error: e,
            onRetry: () => ref.invalidate(lensOptionsProvider),
          ),
          data: (_) => visions.isEmpty
              ? AnimatedEmptyState(
                  art: EmptyArt.frames,
                  title: 'Lens choices are not available right now',
                  message: 'You can still buy this frame as it is.',
                  action: OutlinedButton(
                    onPressed: () => Navigator.of(context).pop(),
                    child: const Text('Back to the frame'),
                  ),
                )
              : _body(visions, coatings),
        ),
        bottomNavigationBar: _bar(),
      ),
    );
  }

  /// Height of the stepper under the app bar title.
  static const double _stepperHeight = 56;

  Widget _body(List<LensOption> visions, List<LensOption> coatings) {
    final Widget child = switch (_step) {
      _lensStep when _vision != null => LensStep(
        vision: _vision!,
        coatings: coatings,
        selected: _coatings,
        onToggle: _toggleCoating,
        onChangeVision: () => _go(_typeStep),
      ),
      _powerStep when _vision != null => PowerStep(
        mode: _mode,
        selectedId: _rxId,
        onLater: () => _chooseMode(PowerMode.later),
        onEyeTest: () => _chooseMode(PowerMode.eyeTest),
        onSaved: _selectSaved,
        onTypeIn: _typeIn,
        onUpload: _upload,
        onSignIn: () => signInFirst(context, ref),
      ),
      _ => PowerTypeStep(
        visions: visions,
        selected: _vision,
        onPick: (LensOption v) => _pickVision(v, coatings),
      ),
    };
    final bool still = MediaQuery.disableAnimationsOf(context);
    return AnimatedSwitcher(
      duration: still ? Duration.zero : AppMotion.medium,
      switchInCurve: AppMotion.enter,
      switchOutCurve: AppMotion.exit,
      transitionBuilder: (Widget child, Animation<double> animation) {
        final bool incoming = child.key == ValueKey<int>(_step);
        // New step slides in from the side we are heading to; the old one
        // leaves the other way.
        final double from = (incoming == _forward) ? 0.12 : -0.12;
        return FadeTransition(
          opacity: animation,
          child: SlideTransition(
            position: animation.drive(
              Tween<Offset>(begin: Offset(from, 0), end: Offset.zero),
            ),
            child: child,
          ),
        );
      },
      child: KeyedSubtree(key: ValueKey<int>(_step), child: child),
    );
  }

  Widget? _bar() {
    final LensOption? vision = _vision;
    if (_step == _typeStep || vision == null) return null;
    final Widget summary = FrameLensPrice(
      frameKes: widget.product.priceKes,
      lensKes: _choice().lensPriceKes,
    );
    if (_step == _lensStep) {
      return StickyActionBar(
        summary: summary,
        primary: FilledButton(
          key: const ValueKey<String>('lens-continue'),
          onPressed: vision.requiresPrescription
              ? () => _go(_powerStep)
              : _finish,
          child: Text(
            vision.requiresPrescription ? 'Continue to your power' : 'Done',
          ),
        ),
      );
    }
    final bool ready = _mode != null && _choice().isComplete;
    return StickyActionBar(
      summary: summary,
      primary: FilledButton(
        key: const ValueKey<String>('power-done'),
        onPressed: ready ? _finish : null,
        child: Text(ready ? 'Done' : 'Choose an option above'),
      ),
    );
  }
}

/// Lens type cards while the options load.
class _OptionsSkeleton extends StatelessWidget {
  const _OptionsSkeleton();

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Loading lens choices',
    child: Shimmer(
      child: ListView(
        physics: const NeverScrollableScrollPhysics(),
        padding: const EdgeInsets.all(AppSpacing.md),
        children: const <Widget>[
          FractionallySizedBox(
            alignment: Alignment.centerLeft,
            widthFactor: 0.6,
            child: ShimmerBox(height: 22),
          ),
          SizedBox(height: AppSpacing.sm),
          FractionallySizedBox(
            alignment: Alignment.centerLeft,
            widthFactor: 0.85,
            child: ShimmerBox(height: 14),
          ),
          SizedBox(height: AppSpacing.lg),
          ShimmerCard(height: 96),
          SizedBox(height: AppSpacing.sm),
          ShimmerCard(height: 96),
          SizedBox(height: AppSpacing.sm),
          ShimmerCard(height: 96),
          SizedBox(height: AppSpacing.sm),
          ShimmerCard(height: 96),
        ],
      ),
    ),
  );
}
