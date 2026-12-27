import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../catalog/catalog_links.dart';
import '../../../core/models/money.dart';
import '../../../core/providers.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/cart.dart';
import '../domain/checkout_draft.dart';
import '../domain/delivery_options.dart';
import '../domain/money_row.dart';
import '../domain/order.dart';
import '../domain/payment_attempt.dart';
import '../domain/payments_config.dart';
import '../state/cart_providers.dart';
import '../state/checkout_providers.dart';
import '../state/payment_providers.dart';
import 'pesapal_webview_screen.dart';
import 'widgets/checkout_banner.dart';
import 'widgets/delivery_choice.dart';
import 'widgets/delivery_quote_card.dart';
import 'widgets/money_summary.dart';
import 'widgets/payment_method_picker.dart';
import 'widgets/payment_panel.dart';
import 'widgets/pickup_pickers.dart';
import 'widgets/product_thumbnail.dart';
import 'widgets/selectable_card.dart';
import 'widgets/shipping_address_form.dart';
import 'widgets/test_mode_banner.dart';
import 'widgets/zone_delivery_card.dart';

/// Checkout, in two stages: choose and place the order, then pay for it.
///
/// The stage is decided by one thing — whether an order exists — and that
/// decision lives in [CheckoutController], not here. Which is why nothing on
/// this screen, on any path, can produce a second order for the same basket:
/// once `state.order` is set the form is gone and every button acts on that
/// order (SPEC-11 P0-4).
class CheckoutScreen extends ConsumerStatefulWidget {
  const CheckoutScreen({super.key});

  @override
  ConsumerState<CheckoutScreen> createState() => _CheckoutScreenState();
}

class _CheckoutScreenState extends ConsumerState<CheckoutScreen>
    with WidgetsBindingObserver {
  final GlobalKey<ShippingAddressFormState> _formKey =
      GlobalKey<ShippingAddressFormState>();
  final GlobalKey _messageKey = GlobalKey();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // An order may be waiting from earlier in the session — the customer went
    // back to the cart, or the app was killed and relaunched. Ask the server
    // what state it is in before offering to pay for it again.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      unawaited(_settleEarlierOrder());
      // Re-read the payment mode: the methods on offer and the test banner
      // must reflect the server now, not the last time checkout was open.
      final AsyncValue<PaymentsConfig> config = ref.read(
        paymentsConfigProvider,
      );
      if (config.hasValue && !config.isLoading) {
        ref.invalidate(paymentsConfigProvider);
      }
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  /// Re-queries on return to the foreground.
  ///
  /// Reading an M-Pesa SMS means leaving the app, so being backgrounded is the
  /// *normal* path through a payment, not an edge case. Both the attempt and
  /// the order are re-read: the attempt because our poll timer may have been
  /// frozen, and the order because the Daraja webhook may have credited it
  /// while we were away (SPEC-11 P0-4).
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) return;
    ref.read(paymentControllerProvider.notifier).onAppResumed();
    ref.read(checkoutControllerProvider.notifier).refreshOrder();
  }

  /// Lets go of an order from an earlier visit once nothing is left to pay.
  ///
  /// It may have been paid, cancelled or expired after the customer walked
  /// away. Holding on to it would show that old order here for the rest of
  /// the session, with no way to buy what is in the bag now.
  Future<void> _settleEarlierOrder() async {
    final CheckoutController checkout = ref.read(
      checkoutControllerProvider.notifier,
    );
    final Order? order = await checkout.refreshOrder();
    if (!mounted || order == null) return;
    final bool paid =
        order.isPaid ||
        ref.read(paymentControllerProvider).phase == PaymentPhase.success;
    if (!paid && order.awaitsPayment) return;

    checkout.completed();
    await ref.read(cartControllerProvider.notifier).refresh();
    if (!mounted) return;
    if (ref.read(cartControllerProvider).value?.isEmpty ?? true) {
      context.go(Routes.orderConfirmationOf(order.id));
    } else {
      _snack(
        paid
            ? 'Order ${order.orderNumber} is paid. This is a new order.'
            : 'Order ${order.orderNumber} is closed. This is a new order.',
      );
    }
  }

  /// Opens an order that is settled, and frees checkout for the next one.
  void _viewOrder(String orderId) {
    ref.read(checkoutControllerProvider.notifier).completed();
    context.go(Routes.orderConfirmationOf(orderId));
  }

  Future<void> _placeOrder() async {
    final ShippingAddressFormState? form = _formKey.currentState;
    final ShippingAddress? address = form?.read();
    if (address == null) {
      final BuildContext? page = _formKey.currentContext;
      if (page != null &&
          ((form?.isMissingBranch ?? false) ||
              (form?.isMissingStation ?? false))) {
        // The card to press sits just above the form.
        showOnPage(page, alignment: 0.6);
      }
      if (form?.isMissingBranch ?? false) {
        _snack('Choose the branch you want to collect from.');
      } else if (form?.isMissingStation ?? false) {
        _snack('Choose the pickup station you want to collect from.');
      } else {
        _snack('Please check the details marked in red.');
      }
      return;
    }
    final CheckoutState current = ref.read(checkoutControllerProvider);
    final DeliveryOptions options =
        ref.read(deliveryOptionsProvider).value ?? DeliveryOptions.none;
    // Same-day goes out only while the address's zone still offers it, so a
    // county edit after ticking it cannot send a choice the server refuses.
    final bool sameDay =
        current.delivery == DeliveryOption.delivery &&
        current.sameDay &&
        options.sameDayOfferedFor(address.county);
    final Order? order = await ref
        .read(checkoutControllerProvider.notifier)
        .placeOrder(
          address,
          pickupStationId: form?.selectedStationId,
          pickupBranchId: form?.selectedBranchId,
          sameDay: sameDay,
        );
    if (!mounted) return;
    if (order == null) {
      // The reason is written at the top of the form, and the button is at the
      // bottom: without this nothing seems to happen.
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final BuildContext? message = _messageKey.currentContext;
        if (message != null && message.mounted) showOnPage(message);
      });
      return;
    }
    final String? savedId = form?.selectedAddressId;
    if (savedId != null) {
      unawaited(rememberLastUsedAddress(savedId));
      ref.invalidate(lastUsedAddressIdProvider);
    }
    // Cash on delivery has no payment step: the order is already `received`.
    if (order.isCashOnDelivery ||
        ref.read(checkoutControllerProvider).method ==
            PaymentMethodOption.cod) {
      ref.read(checkoutControllerProvider.notifier).completed();
      ref.read(cartControllerProvider.notifier).refresh();
      context.go(Routes.orderConfirmationOf(order.id));
    }
  }

  Future<void> _startMpesa(String phone) async {
    final String? orderId = ref.read(checkoutControllerProvider).order?.id;
    if (orderId == null) return;
    await ref
        .read(paymentControllerProvider.notifier)
        .startMpesa(orderId: orderId, phone: phone);
  }

  /// Opens Pesapal, then confirms with our own server.
  ///
  /// The webview is pushed onto the [Navigator] rather than routed through
  /// go_router: it is a modal step inside checkout, not a place a customer
  /// should ever be able to deep-link to or land on via back navigation.
  Future<void> _startPesapal() async {
    final String? orderId = ref.read(checkoutControllerProvider).order?.id;
    if (orderId == null) return;

    final PaymentController payments = ref.read(
      paymentControllerProvider.notifier,
    );
    final String? url = await payments.startPesapal(orderId);
    if (!mounted || url == null) return;

    // Mock mode (C9): the storefront's /payment/test page calls an
    // authenticated endpoint, and the webview carries no web session, so the
    // app offers the same three choices natively. The verdict still comes
    // from confirmPesapal below, through the normal status path.
    if (ref.read(paymentsConfigProvider).value?.isMock ?? false) {
      final Order? pending = ref.read(checkoutControllerProvider).order;
      final bool? success = await showDialog<bool>(
        context: context,
        builder: (BuildContext context) => AlertDialog(
          title: const Text('Test payment — no real money'),
          content: Text(
            key: const Key('mock-pesapal-summary'),
            mockPesapalSummary(pending),
          ),
          actions: <Widget>[
            TextButton(
              onPressed: () => Navigator.of(context).pop(),
              child: const Text('Cancel'),
            ),
            TextButton(
              key: const Key('mock-pesapal-failure'),
              onPressed: () => Navigator.of(context).pop(false),
              child: const Text('Simulate failure'),
            ),
            FilledButton(
              key: const Key('mock-pesapal-success'),
              onPressed: () => Navigator.of(context).pop(true),
              child: const Text('Simulate success'),
            ),
          ],
        ),
      );
      if (!mounted) return;
      if (success == null) {
        await payments.confirmPesapal();
        return;
      }
      await payments.simulateMock(success: success);
      return;
    }

    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (BuildContext context) =>
            PesapalWebViewScreen(redirectUrl: url),
        fullscreenDialog: true,
      ),
    );
    if (!mounted) return;

    // However that window closed — paid, abandoned, crashed — the outcome is
    // decided here, server-side.
    await payments.confirmPesapal();
  }

  Future<void> _confirmStartOver(Order order) async {
    final bool? confirmed = await showDialog<bool>(
      context: context,
      builder: (BuildContext context) => AlertDialog(
        title: const Text('Start a new order?'),
        content: Text(
          'Order ${order.orderNumber} has already been created and is waiting '
          'for payment. Starting over leaves it unpaid — our team will need to '
          'cancel it for you. Pay for it instead if you can.',
        ),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Keep paying'),
          ),
          TextButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Start a new order'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    // startOver() resets the payment attempt too — see CheckoutController.
    ref.read(checkoutControllerProvider.notifier).startOver();
    ref.read(cartControllerProvider.notifier).refresh();
  }

  /// Asked when the customer tries to leave with a payment in flight.
  ///
  /// Not a block — both the order and the attempt survive leaving, and holding
  /// someone hostage on a spinner is its own failure. It is a warning, because
  /// walking away from a live STK prompt and starting again is exactly how
  /// someone ends up paying twice.
  Future<void> _confirmLeaveDuringPayment() async {
    final bool? leave = await showDialog<bool>(
      context: context,
      builder: (BuildContext context) => AlertDialog(
        title: const Text('Leave while paying?'),
        content: const Text(
          "Your payment is still being confirmed. You can come back to this "
          'order and finish — nothing is lost, and you will not be charged '
          'twice. Please do not start a new order in the meantime.',
        ),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Stay here'),
          ),
          TextButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Leave'),
          ),
        ],
      ),
    );
    if (leave != true || !mounted) return;
    // The attempt keeps polling in the background and the order is untouched;
    // returning to /checkout picks both up exactly where they were.
    if (context.canPop()) {
      context.pop();
    } else {
      context.go(Routes.cart);
    }
  }

  void _snack(String message) {
    ScaffoldMessenger.of(context)
      ..clearSnackBars()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  /// Leaves the success panel on screen for a beat, then moves on to the
  /// confirmation — which is a `go`, so the payment screen is not behind it.
  void _onPaid(String orderId) {
    Future<void>.delayed(const Duration(milliseconds: 900), () {
      if (!mounted) return;
      // completed() resets the payment attempt too.
      ref.read(checkoutControllerProvider.notifier).completed();
      ref.read(cartControllerProvider.notifier).refresh();
      context.go(Routes.orderConfirmationOf(orderId));
    });
  }

  @override
  Widget build(BuildContext context) {
    final CheckoutState checkout = ref.watch(checkoutControllerProvider);
    final PaymentAttempt attempt = ref.watch(paymentControllerProvider);
    final AsyncValue<Cart> cartAsync = ref.watch(cartControllerProvider);

    ref.listen<PaymentAttempt>(paymentControllerProvider, (
      PaymentAttempt? previous,
      PaymentAttempt next,
    ) {
      if (next.phase != PaymentPhase.success) return;
      if (previous?.phase == PaymentPhase.success) return;
      final String? orderId =
          next.orderId ?? ref.read(checkoutControllerProvider).order?.id;
      if (orderId != null) _onPaid(orderId);
    });

    final bool paymentInFlight =
        attempt.phase == PaymentPhase.initiating ||
        attempt.phase == PaymentPhase.pending;
    final Cart? formCart = checkout.order == null ? cartAsync.value : null;

    return PopScope(
      // Leaving mid-payment is allowed — the order and the attempt both
      // survive it — but it deserves a warning, because a customer who walks
      // away from a live STK prompt and starts again is the person most likely
      // to pay twice.
      canPop: !paymentInFlight,
      onPopInvokedWithResult: (bool didPop, Object? result) {
        if (didPop) return;
        _confirmLeaveDuringPayment();
      },
      child: Scaffold(
        appBar: AppBar(
          // During a payment the PopScope above asks first, also when this is
          // the only page (opened by a link); it then goes to the bag itself.
          leading: paymentInFlight
              ? const BackButton()
              : fallbackBack(context, Routes.cart),
          title: Text(checkout.order == null ? 'Checkout' : 'Payment'),
        ),
        body: Column(
          children: <Widget>[
            const TestModeBanner(),
            Expanded(child: _body(checkout, attempt, cartAsync)),
          ],
        ),
        bottomNavigationBar: formCart == null || formCart.isEmpty
            ? null
            : _PlaceOrderBar(
                cart: formCart,
                checkout: checkout,
                onPlaceOrder: _placeOrder,
              ),
      ),
    );
  }

  Widget _body(
    CheckoutState checkout,
    PaymentAttempt attempt,
    AsyncValue<Cart> cartAsync,
  ) {
    return checkout.order != null
        ? _PaymentStage(
            order: checkout.order!,
            checkout: checkout,
            attempt: attempt,
            defaultPhone:
                _formKey.currentState?.phone ??
                checkout.order!.shipping?.phone ??
                '',
            onMethodChanged: (PaymentMethodOption method) {
              ref
                  .read(checkoutControllerProvider.notifier)
                  .selectMethod(method);
              ref.read(paymentControllerProvider.notifier).reselect();
            },
            onStartMpesa: _startMpesa,
            onStartPesapal: _startPesapal,
            onRecheck: () =>
                ref.read(paymentControllerProvider.notifier).recheck(),
            onStartOver: () => _confirmStartOver(checkout.order!),
            onViewOrder: () => _viewOrder(checkout.order!.id),
            onSimulate:
                (ref.watch(paymentsConfigProvider).value?.isMock ?? false)
                ? (bool success) => ref
                      .read(paymentControllerProvider.notifier)
                      .simulateMock(success: success)
                : null,
          )
        : cartAsync.when(
            loading: () => const _CheckoutSkeleton(),
            error: (Object error, StackTrace stack) => AppErrorView(
              error: error,
              onRetry: () =>
                  ref.read(cartControllerProvider.notifier).refresh(),
            ),
            data: (Cart cart) => cart.isEmpty
                ? AnimatedEmptyState(
                    art: EmptyArt.cart,
                    title: 'Nothing to check out',
                    message:
                        'Your bag is empty. Add a frame you like and come '
                        'back here to finish.',
                    action: FilledButton(
                      onPressed: () =>
                          context.go(shopLocation(everything: true)),
                      child: const Text('Browse frames'),
                    ),
                  )
                : _FormStage(
                    formKey: _formKey,
                    messageKey: _messageKey,
                    cart: cart,
                    checkout: checkout,
                  ),
          );
  }
}

/// The delivery fee the summary shows, so the total includes it.
///
/// Zone-priced choices use the zone rules the server applies (mirrored in
/// [DeliveryOptions.feeFor] and pinned by tests); otherwise the cart's own
/// server quote — flat fee, free over the threshold, free collection. Null
/// when a station has not been picked yet, so no fee can be named.
num? checkoutDeliveryFee({
  required Cart cart,
  required CheckoutState checkout,
  required DeliveryOptions zones,
}) {
  final bool zonePriced =
      zones.hasZones &&
      (checkout.delivery == DeliveryOption.station ||
          (checkout.delivery == DeliveryOption.delivery &&
              zones.zoneForCounty(checkout.county) != null));
  if (zonePriced) {
    return zones.feeFor(
      option: checkout.delivery,
      subtotalKes: cart.subtotalKes,
      county: checkout.county,
      stationId: checkout.stationId,
      sameDay: checkout.sameDay && zones.sameDayOfferedFor(checkout.county),
    );
  }
  if (checkout.delivery == DeliveryOption.pickup) return 0;
  return cart.delivery?.deliveryFeeKes ?? zones.flatFee(cart.subtotalKes);
}

class _CheckoutSkeleton extends StatelessWidget {
  const _CheckoutSkeleton();

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Loading checkout',
    liveRegion: true,
    child: Shimmer(
      child: ListView(
        physics: const NeverScrollableScrollPhysics(),
        padding: const EdgeInsets.all(AppSpacing.md),
        children: const <Widget>[
          ShimmerCard(height: 72),
          SizedBox(height: AppSpacing.sm),
          ShimmerCard(height: 72),
          SizedBox(height: AppSpacing.lg),
          ShimmerCard(height: 160),
          SizedBox(height: AppSpacing.lg),
          ShimmerCard(height: 140),
        ],
      ),
    ),
  );
}

/// Stage one: how it reaches the customer, how they pay, what they are
/// buying. The commit button is in the sticky bar.
class _FormStage extends ConsumerWidget {
  const _FormStage({
    required this.formKey,
    required this.messageKey,
    required this.cart,
    required this.checkout,
  });

  final GlobalKey<ShippingAddressFormState> formKey;

  /// The message about an order that was not placed.
  final GlobalKey messageKey;
  final Cart cart;
  final CheckoutState checkout;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final CheckoutController controller = ref.read(
      checkoutControllerProvider.notifier,
    );
    final String? customerName = ref
        .watch(authControllerProvider)
        .user
        ?.fullName;
    // Null until the server has said which methods it takes.
    final PaymentsConfig? config = ref.watch(paymentsConfigProvider).value;
    // SPEC-12 F. Loading or failed reads as "no zones": today's checkout.
    final DeliveryOptions zones =
        ref.watch(deliveryOptionsProvider).value ?? DeliveryOptions.none;
    final AsyncValue<List<SavedAddress>> savedAsync = ref.watch(
      savedAddressesProvider,
    );
    final AsyncValue<String?> lastUsed = ref.watch(lastUsedAddressIdProvider);
    final List<SavedAddress> saved =
        savedAsync.ownValue ?? const <SavedAddress>[];
    final SavedAddress? preferred = preferredSavedAddress(
      saved,
      lastUsedId: lastUsed.value,
    );
    // Wait for the last-used lookup before choosing, so the choice is made
    // once rather than jumping from the newest address to the last-used one.
    final bool addressesSettled = !savedAsync.isLoading && !lastUsed.isLoading;
    final SavedAddress? chosen = addressesSettled
        ? chosenSavedAddress(checkout, saved, lastUsedId: lastUsed.value)
        : null;

    final bool pickupInStore = cart.delivery?.pickupInStore ?? true;
    final bool stationsOffered = zones.hasStations;
    if ((checkout.delivery == DeliveryOption.station && !stationsOffered) ||
        (checkout.delivery == DeliveryOption.pickup && !pickupInStore)) {
      WidgetsBinding.instance.addPostFrameCallback(
        (_) => controller.selectDelivery(DeliveryOption.delivery),
      );
    }
    final bool zonePriced =
        zones.hasZones &&
        (checkout.delivery == DeliveryOption.station ||
            (checkout.delivery == DeliveryOption.delivery &&
                zones.zoneForCounty(checkout.county) != null));
    final num? deliveryFeeKes = checkoutDeliveryFee(
      cart: cart,
      checkout: checkout,
      zones: zones,
    );
    // COD first when the server offers it (contract C8).
    final List<PaymentMethodOption> options = config == null
        ? PaymentMethodOption.values
        : PaymentMethodOption.forWireMethods(config.methods);
    if (!options.contains(checkout.method)) {
      // The selected rail is not on offer (e.g. COD was switched off since):
      // move to the first one that is, after this frame.
      WidgetsBinding.instance.addPostFrameCallback(
        (_) => controller.selectMethod(options.first),
      );
    }
    final PickupStation? station = zones.station(checkout.stationId);
    final bool enabled = !checkout.placing;

    int entrance = 0;
    return FormListView(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        0,
        AppSpacing.md,
        AppSpacing.xl,
      ),
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      children: <Widget>[
        if (checkout.stockRejection != null) ...<Widget>[
          const SizedBox(height: AppSpacing.md),
          CheckoutBanner(
            key: messageKey,
            icon: PhosphorIconsLight.package,
            tone: theme.colorScheme.error,
            // Verbatim from the server. `place_order`'s stock guard raises
            // `insufficient_stock:<product>:<wanted>:<available>` and the API
            // turns it into a sentence naming the item and the shortfall —
            // the only part of this the customer can act on.
            message: checkout.stockRejection!,
            action: TextButton(
              onPressed: () => context.go(Routes.cart),
              child: const Text('Review bag'),
            ),
          ),
        ],
        if (checkout.error != null) ...<Widget>[
          const SizedBox(height: AppSpacing.md),
          CheckoutBanner(
            key: messageKey,
            icon: AppIcons.warning,
            tone: theme.colorScheme.error,
            message: checkout.error!,
            action: checkout.maybePlaced
                ? TextButton(
                    key: const Key('checkout-my-orders'),
                    onPressed: () => context.go(Routes.orders),
                    child: const Text('My orders'),
                  )
                : null,
          ),
        ],
        const DeliveryLoadNotice(),
        FadeSlideIn(
          index: entrance++,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              const StepHeading(number: 1, title: 'How you’ll get it'),
              DeliveryModeCards(
                selected: checkout.delivery,
                pickupInStore: pickupInStore,
                stationsOffered: stationsOffered,
                enabled: enabled,
                onSelected: controller.selectDelivery,
              ),
              const SizedBox(height: AppSpacing.sm),
              ...switch (checkout.delivery) {
                DeliveryOption.delivery => <Widget>[
                  if (saved.isNotEmpty || !addressesSettled)
                    const _SubHeading('Deliver to'),
                  if (!addressesSettled)
                    const _AddressesLoading()
                  else ...<Widget>[
                    for (final SavedAddress a in saved) ...<Widget>[
                      SavedAddressCard(
                        address: a,
                        selected: a.id == chosen?.id,
                        onTap: enabled
                            ? () => controller.chooseSavedAddress(a.id)
                            : null,
                      ),
                      const SizedBox(height: AppSpacing.sm),
                    ],
                    if (saved.isNotEmpty)
                      AddChoiceCard(
                        key: const Key('checkout-new-address'),
                        label: 'Add a new address',
                        selected: chosen == null,
                        onTap: enabled ? controller.useNewAddress : null,
                      ),
                  ],
                ],
                DeliveryOption.pickup => <Widget>[
                  const _SubHeading('Collect from'),
                  ChosenBranchCard(
                    branch: checkout.branch,
                    enabled: enabled,
                    onChoose: () async {
                      final PickupBranch? b = await showBranchPickerSheet(
                        context,
                        selectedId: checkout.branch?.id,
                      );
                      if (b != null) controller.chooseBranch(b);
                    },
                  ),
                ],
                DeliveryOption.station => <Widget>[
                  const _SubHeading('Collect from'),
                  ChosenStationCard(
                    station: station,
                    enabled: enabled,
                    onChoose: () async {
                      final PickupStation? s = await showStationPickerSheet(
                        context,
                        stations: zones.stations,
                        selectedId: checkout.stationId,
                      );
                      if (s != null) controller.selectStation(s.id);
                    },
                  ),
                ],
              },
              if (zonePriced) ...<Widget>[
                const SizedBox(height: AppSpacing.md),
                ZoneDeliveryCard(
                  options: zones,
                  option: checkout.delivery,
                  subtotalKes: cart.subtotalKes,
                  county: checkout.county,
                  stationId: checkout.stationId,
                  sameDay: checkout.sameDay,
                  onSameDayChanged: controller.setSameDay,
                ),
              ] else if (cart.delivery != null) ...<Widget>[
                const SizedBox(height: AppSpacing.md),
                DeliveryQuoteCard(
                  quote: cart.delivery!,
                  pickup: checkout.delivery == DeliveryOption.pickup,
                ),
              ],
              if (checkout.delivery != DeliveryOption.delivery ||
                  (addressesSettled && chosen == null))
                _SubHeading(
                  checkout.delivery == DeliveryOption.delivery
                      ? 'New delivery address'
                      : 'Who is collecting',
                )
              else
                const SizedBox(height: AppSpacing.md),
              ShippingAddressForm(
                key: formKey,
                delivery: checkout.delivery,
                enabled: enabled,
                initialName: customerName,
                savedAddress: chosen,
                contactSeed: preferred?.shipping,
                branch: checkout.branch,
                station: station,
                onCountyChanged: controller.setCounty,
              ),
            ],
          ),
        ),
        FadeSlideIn(
          index: entrance++,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              const StepHeading(number: 2, title: 'How you’ll pay'),
              PaymentMethodPicker(
                selected: checkout.method,
                onChanged: controller.selectMethod,
                options: options,
                enabled: enabled,
                codDescription: _codDescription(checkout.delivery),
              ),
            ],
          ),
        ),
        FadeSlideIn(
          index: entrance++,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              StepHeading(
                number: 3,
                title: 'Order summary',
                subtitle:
                    '${cart.itemCount} '
                    '${cart.itemCount == 1 ? 'item' : 'items'}',
              ),
              OutlineCard(
                key: const Key('checkout-summary'),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    for (final CartLine line in cart.lines)
                      _SummaryLine(line: line),
                    const Divider(height: AppSpacing.lg),
                    MoneySummary(
                      rows: cart.checkoutRows(deliveryFeeKes: deliveryFeeKes),
                      footnote:
                          'The final total is confirmed when the order is '
                          'placed.',
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  static String _codDescription(DeliveryOption delivery) => switch (delivery) {
    DeliveryOption.delivery =>
      'Pay the rider when it arrives — cash or M-Pesa.',
    DeliveryOption.pickup => 'Pay at the branch when you collect it.',
    DeliveryOption.station => 'Pay when you collect it from the station.',
  };
}

class _SubHeading extends StatelessWidget {
  const _SubHeading(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: AppSpacing.md, bottom: AppSpacing.sm),
    child: Text(
      text,
      style: Theme.of(context).textTheme.titleSmall
          ?.copyWith(fontWeight: FontWeight.w700),
    ),
  );
}

class _AddressesLoading extends StatelessWidget {
  const _AddressesLoading();

  @override
  Widget build(BuildContext context) => const Shimmer(
    child: Column(
      children: <Widget>[
        ShimmerCard(height: 72),
        SizedBox(height: AppSpacing.sm),
      ],
    ),
  );
}

/// One bag line in the order summary: picture, name, lenses, quantity and
/// the server's line price.
class _SummaryLine extends StatelessWidget {
  const _SummaryLine({required this.line});

  final CartLine line;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.sm),
      child: Row(
        children: <Widget>[
          ProductThumbnail(imageUrl: line.product.imageUrl, size: 44),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  line.product.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodyMedium?.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
                Text(
                  <String>[
                    'Qty ${line.quantity}',
                    line.lens?.title ?? 'Frame only',
                  ].join(' · '),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          Text(formatKes(line.lineTotalKes), style: theme.textTheme.bodyMedium),
        ],
      ),
    );
  }
}

/// The sticky "Place order · KSh 16,540" bar, with one line on what happens
/// to the money.
class _PlaceOrderBar extends ConsumerWidget {
  const _PlaceOrderBar({
    required this.cart,
    required this.checkout,
    required this.onPlaceOrder,
  });

  final Cart cart;
  final CheckoutState checkout;
  final Future<void> Function() onPlaceOrder;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final DeliveryOptions zones =
        ref.watch(deliveryOptionsProvider).value ?? DeliveryOptions.none;
    final List<MoneyRow> rows = cart.checkoutRows(
      deliveryFeeKes: checkoutDeliveryFee(
        cart: cart,
        checkout: checkout,
        zones: zones,
      ),
    );
    final MoneyRow total = rows.lastWhere(
      (MoneyRow r) => r.emphasis == MoneyRowEmphasis.total,
    );
    final bool beforeDelivery = total.label != 'Total';
    final bool cod = checkout.method == PaymentMethodOption.cod;

    return StickyActionBar(
      summary: Row(
        children: <Widget>[
          Icon(
            cod ? PhosphorIconsLight.money : PhosphorIconsLight.lockSimple,
            size: 16,
            color: theme.colorScheme.onSurfaceVariant,
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Text(
              cod
                  ? 'Nothing is charged now. You pay when you get it.'
                  : 'Placing the order does not charge you. You pay next.',
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ),
        ],
      ),
      primary: FilledButton(
        key: const Key('checkout-place-order'),
        onPressed: checkout.placing ? null : () => onPlaceOrder(),
        child: checkout.placing
            ? const SizedBox(
                height: 18,
                width: 18,
                child: CircularProgressIndicator(strokeWidth: 2),
              )
            : FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(
                  beforeDelivery
                      ? 'Place order'
                      : 'Place order · ${formatKes(total.amountKes)}',
                ),
              ),
      ),
    );
  }
}

/// Stage two: the order exists; pay for it.
class _PaymentStage extends StatelessWidget {
  const _PaymentStage({
    required this.order,
    required this.checkout,
    required this.attempt,
    required this.defaultPhone,
    required this.onMethodChanged,
    required this.onStartMpesa,
    required this.onStartPesapal,
    required this.onRecheck,
    required this.onStartOver,
    required this.onViewOrder,
    this.onSimulate,
  });

  final void Function(bool success)? onSimulate;
  final Order order;
  final CheckoutState checkout;
  final PaymentAttempt attempt;
  final String defaultPhone;
  final ValueChanged<PaymentMethodOption> onMethodChanged;
  final ValueChanged<String> onStartMpesa;
  final VoidCallback onStartPesapal;
  final VoidCallback onRecheck;
  final VoidCallback onStartOver;
  final VoidCallback onViewOrder;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);

    // The order stopped being payable while we were looking at it — paid by a
    // webhook, or cancelled. Offering "pay now" here would only earn a 409.
    if (!order.awaitsPayment && attempt.phase != PaymentPhase.success) {
      return ListView(
        padding: const EdgeInsets.all(AppSpacing.md),
        children: <Widget>[
          CheckoutBanner(
            icon: order.isPaid ? AppIcons.checkCircle : AppIcons.info,
            tone: order.isPaid
                ? AppColors.success.tone(context)
                : AppColors.warning,
            message:
                checkout.notice ??
                'Order ${order.orderNumber} is no longer awaiting payment.',
          ),
          const SizedBox(height: AppSpacing.lg),
          FilledButton(
            onPressed: onViewOrder,
            child: const Text('View your order'),
          ),
        ],
      );
    }

    return FormListView(
      padding: const EdgeInsets.all(AppSpacing.md),
      children: <Widget>[
        if (checkout.notice != null) ...<Widget>[
          CheckoutBanner(
            icon: AppIcons.info,
            tone: AppColors.info.tone(context),
            message: checkout.notice!,
          ),
          const SizedBox(height: AppSpacing.md),
        ],
        PaymentPanel(
          order: order,
          attempt: attempt,
          method: checkout.method,
          defaultPhone: defaultPhone,
          onMethodChanged: onMethodChanged,
          onStartMpesa: onStartMpesa,
          onStartPesapal: onStartPesapal,
          onRecheck: onRecheck,
          onSimulate: onSimulate,
        ),
        if (attempt.isRecoverable ||
            attempt.phase == PaymentPhase.idle) ...<Widget>[
          const SizedBox(height: AppSpacing.xl),
          const Divider(height: 1),
          const SizedBox(height: AppSpacing.md),
          Text(
            'Trying again always pays for order ${order.orderNumber}. A new '
            'order is only created if you explicitly ask for one.',
            textAlign: TextAlign.center,
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.outline,
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          TextButton(
            onPressed: onStartOver,
            child: const Text('Start a new order'),
          ),
        ],
      ],
    );
  }
}

/// The mock Pesapal dialog's text: which order, and how much the simulated
/// card payment is for (the server's total, not a client sum).
String mockPesapalSummary(Order? order) {
  if (order == null) return 'Choose how this simulated card payment ends.';
  return 'Order ${order.orderNumber} · ${formatKes(order.totalKes)}. '
      'Choose how this simulated card payment ends.';
}
