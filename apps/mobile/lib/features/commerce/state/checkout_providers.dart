import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/providers.dart';
import '../data/checkout_repository.dart';
import '../domain/branch_choice.dart';
import '../domain/cart.dart';
import '../domain/checkout_draft.dart';
import '../domain/customer_error_copy.dart';
import '../domain/delivery_options.dart';
import '../domain/order.dart';
import '../../orders/state/orders_providers.dart' show ordersFeedProvider;
import 'cart_providers.dart';
import 'payment_providers.dart';

final Provider<CheckoutRepository> checkoutRepositoryProvider =
    Provider<CheckoutRepository>(
      (Ref ref) => CheckoutRepository(ref.watch(apiClientProvider)),
    );

/// The customer's saved addresses, for prefilling the form. A failure is never
/// fatal: see `DeliveryLoadNotice`.
final FutureProvider<List<SavedAddress>> savedAddressesProvider =
    FutureProvider<List<SavedAddress>>(
      (Ref ref) {
        watchCustomer(ref, savedAddressesProvider);
        return ref.watch(checkoutRepositoryProvider).savedAddresses();
      },
      // Read again each time the bag or checkout opens: an address may have
      // been added, changed or deleted under Account since.
      isAutoDispose: true,
    );

const String _lastAddressKey = 'checkout.lastAddressId';

/// The saved address the last order on this device went to, so checkout can
/// start from it when the customer has no default. Never fatal: storage that
/// cannot be read just means no preference.
final FutureProvider<String?> lastUsedAddressIdProvider =
    FutureProvider<String?>((Ref ref) async {
      try {
        final SharedPreferences prefs = await SharedPreferences.getInstance();
        return prefs.getString(_lastAddressKey);
      } on Object {
        return null;
      }
    });

/// Records [addressId] as the last one used. Best effort.
Future<void> rememberLastUsedAddress(String addressId) async {
  try {
    final SharedPreferences prefs = await SharedPreferences.getInstance();
    await prefs.setString(_lastAddressKey, addressId);
  } on Object {
    // Losing a convenience is not worth failing a checkout over.
  }
}

/// One order, read fresh from the server.
///
/// The confirmation screen fetches by id rather than reading
/// [checkoutControllerProvider]'s copy, so it works for a deep link, a push
/// notification and a relaunch — not only for the session that placed it.
/// Named for this slice to leave `orderDetailProvider` free for the orders
/// feature (SPEC-11 P0-5).
// Type left to inference: `FutureProviderFamily` is not among the symbols
// flutter_riverpod re-exports, so it cannot be written down here.
final confirmationOrderProvider = FutureProvider.autoDispose
    .family<Order, String>(
      (Ref ref, String orderId) =>
          ref.watch(checkoutRepositoryProvider).fetchOrder(orderId),
    );

/// Branches available for pickup. Loaded lazily — a customer who is having it
/// delivered never triggers the call.
final FutureProvider<List<PickupBranch>> pickupBranchesProvider =
    FutureProvider<List<PickupBranch>>(
      (Ref ref) => ref.watch(checkoutRepositoryProvider).pickupBranches(),
    );

/// Where the customer is, for sorting pickup branches by distance — only when
/// location permission has **already** been granted. Checkout never asks for
/// it: a permission prompt in the middle of paying is the wrong moment, and
/// the branch tab is where that question belongs. Null whenever the answer is
/// not immediately available (not granted, services off, no fix, no plugin).
final FutureProvider<GeoPoint?> pickupOriginProvider =
    FutureProvider<GeoPoint?>((Ref ref) async {
      try {
        final LocationPermission permission =
            await Geolocator.checkPermission();
        if (permission != LocationPermission.whileInUse &&
            permission != LocationPermission.always) {
          return null;
        }
        final Position fix =
            await Geolocator.getLastKnownPosition() ??
            await Geolocator.getCurrentPosition(
              locationSettings: const LocationSettings(
                accuracy: LocationAccuracy.low,
                timeLimit: Duration(seconds: 5),
              ),
            );
        return (lat: fix.latitude, lng: fix.longitude);
      } on Object {
        return null;
      }
    });

/// Delivery zones and pickup stations (SPEC-12 F). Loading or failed, checkout
/// goes on with [DeliveryOptions.none] (the flat fee), and
/// `DeliveryLoadNotice` says so when it failed.
final FutureProvider<DeliveryOptions> deliveryOptionsProvider =
    FutureProvider<DeliveryOptions>(
      (Ref ref) => ref.watch(checkoutRepositoryProvider).deliveryOptions(),
      // One failed read must not hide pickup stations and zone fees for the
      // rest of the session.
      isAutoDispose: true,
    );

/// Checkout as the customer sees it: a form, then an order, then a payment.
class CheckoutState {
  const CheckoutState({
    this.delivery = DeliveryOption.delivery,
    this.method = PaymentMethodOption.cod,
    this.order,
    this.placing = false,
    this.error,
    this.stockRejection,
    this.notice,
    this.sameDay = false,
    this.county = '',
    this.stationId,
    this.branch,
    this.savedAddressId,
    this.newAddress = false,
    this.maybePlaced = false,
  });

  final DeliveryOption delivery;

  /// Same-day ticked (home delivery only; sent only while the zone offers it).
  final bool sameDay;

  /// The county typed in the form, for the zone fee display. Display only:
  /// the server reads the county from the shipping address it is sent.
  final String county;

  /// The pickup station chosen, for the fee display and the order.
  final String? stationId;

  /// The branch chosen for collection. Chosen on the bag or at checkout and
  /// sent as `pickupBranchId`.
  final PickupBranch? branch;

  /// The saved address the customer picked for delivery. Null means "the
  /// preferred one" (default, else last used) unless [newAddress] is set.
  final String? savedAddressId;

  /// The customer chose to type a new address rather than use a saved one.
  final bool newAddress;
  final PaymentMethodOption method;

  /// The order, once `POST /checkout` has succeeded.
  ///
  /// Its presence is the single fact that stops a second order being created.
  /// Every retry, every change of payment method, every resume after the app
  /// was backgrounded pays for *this* order.
  final Order? order;

  final bool placing;

  /// A server-written failure from `POST /checkout`.
  final String? error;

  /// [error] is about an order that may exist all the same: the answer never
  /// came and could not be looked up. The page then offers "My orders".
  final bool maybePlaced;

  /// The stock guard's 409 message, held separately because it gets its own
  /// treatment: it names the item and the only useful action is "go fix the
  /// cart", not "try again".
  final String? stockRejection;

  /// An informational line — e.g. an order that turned out to be already paid,
  /// or one that is no longer payable.
  final String? notice;

  /// True once an order exists. The address and delivery option are then fixed:
  /// they are recorded on the order server-side, and re-submitting the form
  /// would place a second one.
  bool get isLocked => order != null;

  /// True when there is an order still waiting to be paid for.
  bool get hasPayableOrder => order != null && order!.awaitsPayment;

  CheckoutState copyWith({
    DeliveryOption? delivery,
    PaymentMethodOption? method,
    Order? order,
    bool? placing,
    String? error,
    String? stockRejection,
    String? notice,
    bool? sameDay,
    String? county,
    String? stationId,
    PickupBranch? branch,
    String? savedAddressId,
    bool? newAddress,
    bool? maybePlaced,
    bool clearSavedAddress = false,
    bool clearOrder = false,
    bool clearMessages = false,
  }) => CheckoutState(
    delivery: delivery ?? this.delivery,
    sameDay: sameDay ?? this.sameDay,
    county: county ?? this.county,
    stationId: stationId ?? this.stationId,
    branch: branch ?? this.branch,
    savedAddressId: clearSavedAddress
        ? null
        : (savedAddressId ?? this.savedAddressId),
    newAddress: newAddress ?? this.newAddress,
    method: method ?? this.method,
    order: clearOrder ? null : (order ?? this.order),
    placing: placing ?? this.placing,
    error: clearMessages ? null : (error ?? this.error),
    maybePlaced: !clearMessages && (maybePlaced ?? this.maybePlaced),
    stockRejection: clearMessages
        ? null
        : (stockRejection ?? this.stockRejection),
    notice: clearMessages ? null : (notice ?? this.notice),
  );
}

/// Owns the checkout form and, crucially, the order it produced.
///
/// **This provider is keep-alive on purpose.** If it disposed with the
/// checkout screen, a customer who backgrounded the app mid-payment, or who
/// stepped back to the cart to check something, would return to an empty
/// checkout and place a second order for a basket that had already been
/// ordered. Holding the order id for the session is what makes "retry or
/// switch method without creating a second order" (SPEC-11 P0-4) structurally
/// true rather than a thing the UI politely tries not to do.
class CheckoutController extends Notifier<CheckoutState> {
  @override
  CheckoutState build() {
    // Starts empty for whoever signs in next: the order, the address and the
    // branch in here belong to one customer.
    ref.watch(customerIdProvider);
    _unsure = false;
    return const CheckoutState();
  }

  /// An attempt went out and its answer never came, so an order may exist.
  /// Stays set until one is found: a slow server can still finish the first
  /// attempt after we have looked.
  bool _unsure = false;

  static const String _mayBePlaced =
      'The connection dropped before we heard back, so your order may have '
      'been placed. Please check My orders before trying again.';

  CheckoutRepository get _repo => ref.read(checkoutRepositoryProvider);

  void selectDelivery(DeliveryOption option) {
    if (state.isLocked) return;
    state = state.copyWith(delivery: option);
  }

  void setSameDay(bool value) {
    if (state.isLocked) return;
    state = state.copyWith(sameDay: value);
  }

  void selectStation(String stationId) {
    if (state.isLocked) return;
    state = state.copyWith(stationId: stationId);
  }

  /// The branch to collect from (also switches the choice to collection).
  void chooseBranch(PickupBranch branch) {
    if (state.isLocked) return;
    state = state.copyWith(delivery: DeliveryOption.pickup, branch: branch);
  }

  /// A saved address to deliver to (also switches the choice to delivery).
  void chooseSavedAddress(String addressId) {
    if (state.isLocked) return;
    state = state.copyWith(
      delivery: DeliveryOption.delivery,
      savedAddressId: addressId,
      newAddress: false,
    );
  }

  /// Deliver to an address the customer will type at checkout.
  void useNewAddress() {
    if (state.isLocked) return;
    state = state.copyWith(
      delivery: DeliveryOption.delivery,
      newAddress: true,
      clearSavedAddress: true,
    );
  }

  void setCounty(String county) {
    if (state.isLocked || county == state.county) return;
    state = state.copyWith(county: county);
  }

  /// Switches the rail. Legal at any time, including after the order exists:
  /// `assertPayable` only checks that the order is unpaid and still
  /// `pending_payment`, not which method it was created with, and a successful
  /// charge overwrites `payment_method` with whichever rail actually paid.
  void selectMethod(PaymentMethodOption option) =>
      state = state.copyWith(method: option);

  void clearMessages() => state = state.copyWith(clearMessages: true);

  /// Places the order — at most once per basket.
  ///
  /// Returns the existing order untouched if there already is one. This early
  /// return is the whole safety property: every caller (first attempt, retry
  /// after a timeout, switch from M-Pesa to Pesapal) funnels through here, and
  /// only the first one reaches `POST /checkout`.
  ///
  /// When an answer is lost (a dropped connection, a timeout, a 5xx) the order
  /// may exist although nobody told us. The server is then asked, straight
  /// away and again before anything more is sent, because a second order is
  /// worse than a slow button.
  Future<Order?> placeOrder(
    ShippingAddress address, {
    String? pickupStationId,
    String? pickupBranchId,
    bool sameDay = false,
  }) async {
    final Order? existing = state.order;
    if (existing != null) return existing;
    if (state.placing) return null;

    state = state.copyWith(placing: true, clearMessages: true);
    if (_unsure) {
      try {
        final Order? placed = await _orderPlacedUnheard();
        if (placed != null) return _adopt(placed);
      } catch (_) {
        state = state.copyWith(
          placing: false,
          error: _mayBePlaced,
          maybePlaced: true,
        );
        return null;
      }
    }
    try {
      final CheckoutResult result = await _repo.placeOrder(
        method: state.method,
        address: address,
        delivery: state.delivery,
        pickupStationId: pickupStationId,
        pickupBranchId: pickupBranchId,
        sameDay: sameDay,
        // Sent from the cart's applied promo because `place_order` does not
        // read the cart's stored code — it only applies what checkout passes.
        // Omitting it is how the web checkout once billed the undiscounted
        // total. The server re-validates it regardless.
        promoCode: ref.read(cartControllerProvider).value?.promo?.code,
      );

      return _adopt(result.order);
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      if (e.outcomeUnknown) _unsure = true;
      if (_unsure) {
        try {
          final Order? placed = await _orderPlacedUnheard();
          if (placed != null) return _adopt(placed);
        } catch (_) {
          state = state.copyWith(
            placing: false,
            error: _mayBePlaced,
            maybePlaced: true,
          );
          return null;
        }
      }
      // Refused: something in the bag is not as this page shows it (stock, a
      // price, a promo code, or it was emptied on another device).
      if (e.statusCode == 400 || e.statusCode == 409) {
        unawaited(ref.read(cartControllerProvider.notifier).refresh());
      }
      // 409 is the stock guard (0020) or a race in `deduct_stock_fifo`. Its
      // message names the item and the shortfall; it is shown verbatim.
      // TOO_MANY_PENDING_ORDERS and COD_LIMIT carry stable codes (C5/C8)
      // and get our own copy; any other 409 is the stock guard.
      final String? coded = paymentErrorCopy(e);
      final bool isStock = coded == null && e.statusCode == 409;
      state = state.copyWith(
        placing: false,
        error: isStock ? null : (coded ?? customerErrorCopy(e)),
        stockRejection: isStock ? e.message : null,
      );
      return null;
    }
  }

  /// Holds [order] as the one this checkout is about.
  Order _adopt(Order order) {
    _unsure = false;
    // The cart is emptied server-side inside the same transaction, so the
    // local copy is stale the moment an order exists. So is anything added
    // before it that was never confirmed.
    ref.read(cartRequestIdsProvider).clear();
    unawaited(ref.read(cartControllerProvider.notifier).refresh());
    ref.invalidate(ordersFeedProvider);
    state = state.copyWith(order: order, placing: false, clearMessages: true);
    return order;
  }

  /// The order an unanswered attempt created, or null when it created none.
  ///
  /// `place_order` empties the bag in the same transaction that writes the
  /// order. So a bag that still has something in it means no order, and an
  /// empty one means the latest order is ours, unless it is too old to be: the
  /// bag may have been emptied on another device. That, like a failed look,
  /// throws, because then nobody knows.
  Future<Order?> _orderPlacedUnheard() async {
    final Cart cart = await ref.read(cartRepositoryProvider).fetch();
    if (!cart.isEmpty) return null;
    final Order? latest = await _repo.newestOrder();
    final DateTime? at = latest?.createdAt;
    if (latest == null ||
        at == null ||
        DateTime.now().difference(at).abs() > const Duration(minutes: 15)) {
      throw StateError('An empty bag, and no recent order to explain it.');
    }
    return latest;
  }

  /// Re-reads the order from the server.
  ///
  /// Called when the payment screen appears and whenever the app comes back to
  /// the foreground. The webhook and the reconciliation cron both credit
  /// orders independently of anything the app does, so the order — not the
  /// app's polling — is the authority on whether it has been paid.
  Future<Order?> refreshOrder() async {
    final Order? current = state.order;
    if (current == null) return null;
    try {
      final Order fresh = await _repo.fetchOrder(current.id);
      // Rebuilt rather than copied so a notice that no longer applies is
      // genuinely gone: `copyWith` reads null as "leave it alone".
      state = CheckoutState(
        delivery: state.delivery,
        sameDay: state.sameDay,
        county: state.county,
        stationId: state.stationId,
        branch: state.branch,
        savedAddressId: state.savedAddressId,
        newAddress: state.newAddress,
        method: state.method,
        order: fresh,
        notice: fresh.awaitsPayment
            ? null
            : fresh.isPaid
            ? 'Payment confirmed for order ${fresh.orderNumber}.'
            : 'Order ${fresh.orderNumber} is no longer awaiting payment '
                  '(${fresh.status.replaceAll('_', ' ')}).',
      );
      return fresh;
    } on ApiException {
      // Leave the last known order in place. A failed refresh is a network
      // problem, not evidence that the order changed.
      return current;
    }
  }

  /// Adopts an existing unpaid order (from My orders → "Pay now") as the one
  /// checkout pays for. Returns false when it is not payable any more.
  ///
  /// Any attempt belonging to a different order is dropped first, for the
  /// reason spelled out on [_clear].
  Future<bool> resumeOrder(String orderId) async {
    if (state.order?.id == orderId) {
      await refreshOrder();
      return state.hasPayableOrder;
    }
    final Order fresh = await _repo.fetchOrder(orderId);
    if (!fresh.awaitsPayment) return false;
    ref.read(paymentControllerProvider.notifier).reset();
    final PaymentMethodOption method = PaymentMethodOption.online.firstWhere(
      (PaymentMethodOption o) => o.wire == fresh.paymentMethod,
      orElse: () => PaymentMethodOption.mpesa,
    );
    state = CheckoutState(method: method, order: fresh);
    return true;
  }

  /// Forgets the current order so the next checkout creates a new one.
  ///
  /// Only ever called from an explicit, confirmed customer action ("start a
  /// new order"), never automatically: the order still exists server-side as
  /// an unpaid `pending_payment` row, and walking away from one silently is
  /// how a customer ends up with two.
  void startOver() => _clear();

  /// Clears everything after a successful payment.
  void completed() => _clear();

  /// Drops the order **and** the payment attempt together.
  ///
  /// These two must move as one. `PaymentController._alreadyPaid` queries
  /// whatever `checkoutRequestId` / `orderTrackingId` sit in its state, and
  /// those belong to the order being abandoned here. Left behind, the next
  /// order's first payment attempt asks the provider about the *previous*
  /// order's id, is told it was paid, and marks a new and entirely unpaid
  /// order as successful.
  ///
  /// This used to be two calls every caller had to remember to pair. The one
  /// that eventually forgot would have shipped that bug, so the pairing lives
  /// here instead.
  void _clear() {
    ref.invalidate(ordersFeedProvider);
    ref.read(paymentControllerProvider.notifier).reset();
    _unsure = false;
    state = const CheckoutState();
  }
}

final NotifierProvider<CheckoutController, CheckoutState>
checkoutControllerProvider =
    NotifierProvider<CheckoutController, CheckoutState>(CheckoutController.new);
