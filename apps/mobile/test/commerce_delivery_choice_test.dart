import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/commerce/data/checkout_repository.dart';
import 'package:optex_mobile/features/commerce/domain/branch_choice.dart';
import 'package:optex_mobile/features/commerce/domain/checkout_draft.dart';
import 'package:optex_mobile/features/commerce/domain/delivery_options.dart';
import 'package:optex_mobile/features/commerce/domain/delivery_promise.dart';
import 'package:optex_mobile/features/commerce/domain/lens_summary.dart';
import 'package:optex_mobile/features/commerce/domain/order.dart';
import 'package:optex_mobile/features/commerce/state/checkout_providers.dart';
import 'package:optex_mobile/features/commerce/ui/widgets/delivery_choice.dart';

import 'support/fake_http.dart';

const ShippingAddress _ship = ShippingAddress(
  name: 'Wanjiru Kamau',
  phone: '0712345678',
  address: '3 Ngong Rd',
  city: 'Nairobi',
  county: 'Nairobi',
);

const DeliveryQuote _flatQuote = DeliveryQuote(
  deliveryFeeKes: 300,
  flatFeeKes: 300,
  freeOverKes: 5000,
  freeDelivery: false,
  remainingForFreeKes: 1500,
  pickupInStore: true,
  nairobiSameDay: false,
);

void main() {
  group('PickupBranch', () {
    test('reads hours as lists or maps, and lat/lng as numbers or text', () {
      final PickupBranch b = PickupBranch.fromJson(<String, dynamic>{
        'id': 'b1',
        'name': 'Westlands',
        'address': 'Sarit Centre',
        'town': 'Nairobi',
        'lat': '-1.2615',
        'lng': 36.8027,
        'hours': <String, dynamic>{
          'mon': <String>['09:00', '18:00'],
          'sat': <String, dynamic>{'open': '10:00', 'close': '16:00'},
          'sun': null,
        },
      });
      expect(b.lat, closeTo(-1.2615, 1e-9));
      expect(b.lng, closeTo(36.8027, 1e-9));
      expect(b.where, 'Sarit Centre, Nairobi');
      // 2026-12-07 is a Monday, 12 a Saturday, 13 a Sunday.
      expect(b.todayLabel(DateTime(2026, 12, 7)), 'Open today 09:00–18:00');
      expect(b.todayLabel(DateTime(2026, 12, 12)), 'Open today 10:00–16:00');
      expect(b.todayLabel(DateTime(2026, 12, 13)), 'Closed today');
      // A closure (a public holiday) beats the weekly hours.
      expect(
        b.todayLabel(DateTime(2026, 12, 7), closure: 'Public holiday'),
        'Closed today · Public holiday',
      );
    });

    test('no published hours says nothing rather than "closed"', () {
      final PickupBranch b = PickupBranch.fromJson(<String, dynamic>{
        'id': 'b2',
        'name': 'Kisumu',
      });
      expect(b.todayLabel(DateTime(2026, 12, 7)), isNull);
      expect(b.hasCoordinates, isFalse);
    });
  });

  group('branchOptions', () {
    const PickupBranch westlands = PickupBranch(
      id: 'w',
      name: 'Westlands',
      town: 'Nairobi',
      lat: -1.2615,
      lng: 36.8027,
    );
    const PickupBranch mombasa = PickupBranch(
      id: 'm',
      name: 'Mombasa Nyali',
      town: 'Mombasa',
      lat: -4.0435,
      lng: 39.7146,
    );
    const PickupBranch karen = PickupBranch(
      id: 'k',
      name: 'Karen',
      town: 'Nairobi',
    );
    const List<PickupBranch> all = <PickupBranch>[mombasa, westlands, karen];

    test('alphabetical with no location, and no distances shown', () {
      final List<BranchOption> out = branchOptions(all);
      expect(out.map((BranchOption o) => o.branch.id), <String>['k', 'm', 'w']);
      expect(out.every((BranchOption o) => o.distanceLabel == null), isTrue);
    });

    test(
      'nearest first when the location is known; unmapped branches last',
      () {
        final List<BranchOption> out = branchOptions(
          all,
          origin: (lat: -1.2921, lng: 36.8219), // Nairobi CBD
        );
        expect(out.map((BranchOption o) => o.branch.id), <String>[
          'w',
          'm',
          'k',
        ]);
        expect(out.first.distanceLabel, endsWith('km'));
        expect(out.last.distanceLabel, isNull);
      },
    );

    test('search matches name, address or town, ignoring case', () {
      expect(
        branchOptions(
          all,
          query: ' nairobi ',
        ).map((BranchOption o) => o.branch.id),
        <String>['k', 'w'],
      );
      expect(branchOptions(all, query: 'nyali').single.branch.id, 'm');
      expect(branchOptions(all, query: 'eldoret'), isEmpty);
    });

    test('distance labels', () {
      expect(
        const BranchOption(branch: karen, distanceKm: 0.85).distanceLabel,
        '850 m',
      );
      expect(
        const BranchOption(branch: karen, distanceKm: 2.44).distanceLabel,
        '2.4 km',
      );
      expect(
        const BranchOption(branch: karen, distanceKm: 38.4).distanceLabel,
        '38 km',
      );
    });
  });

  group('deliveryPromise', () {
    test('no zones: the cart quote, with the server progress message', () {
      final DeliveryPromise p = deliveryPromise(
        quote: _flatQuote,
        options: DeliveryOptions.none,
        subtotalKes: 3500,
      );
      expect(p.headline, contains('300'));
      expect(p.headline, contains('free from'));
      expect(p.progressMessage, 'Add KSh 1,500 more for free delivery');
      expect(p.progress, closeTo(0.7, 1e-9));
      expect(p.notes, <String>['Or collect it free from any Optex branch.']);
    });

    test('free delivery says so and shows no progress bar', () {
      final DeliveryPromise p = deliveryPromise(
        quote: const DeliveryQuote(
          deliveryFeeKes: 0,
          flatFeeKes: 300,
          freeOverKes: 5000,
          freeDelivery: true,
          remainingForFreeKes: 0,
          pickupInStore: false,
          nairobiSameDay: false,
        ),
        options: DeliveryOptions.none,
        subtotalKes: 7000,
      );
      expect(p.headline, 'Free delivery on this order');
      expect(p.progress, isNull);
      expect(p.notes, isEmpty);
    });

    const DeliveryZone nairobi = DeliveryZone(
      id: 'z1',
      name: 'Nairobi',
      counties: <String>['Nairobi'],
      feeKes: 250,
      freeFromKes: 4000,
      sameDayAvailable: true,
      sameDayFeeKes: 200,
      sameDayCutoff: '12:00',
      sameDayOpenNow: true,
    );
    const DeliveryZone coast = DeliveryZone(
      id: 'z2',
      name: 'Coast',
      counties: <String>['Mombasa'],
      feeKes: 600,
    );
    const DeliveryOptions zoned = DeliveryOptions(
      flatFeeKes: 300,
      zones: <DeliveryZone>[nairobi, coast],
    );

    test('with zones and no address, no single fee is quoted', () {
      final DeliveryPromise p = deliveryPromise(
        quote: _flatQuote,
        options: zoned,
        subtotalKes: 3500,
      );
      expect(p.headline, 'Delivery is priced by area');
      expect(p.progressMessage, isNull);
      expect(
        p.notes,
        contains('Same-day delivery in Nairobi if you order before 12:00.'),
      );
      expect(
        p.notes,
        contains('You will see the fee for your address at checkout.'),
      );
    });

    test("the customer's zone sets the fee and the same-day line", () {
      final DeliveryPromise inNairobi = deliveryPromise(
        quote: _flatQuote,
        options: zoned,
        subtotalKes: 3500,
        county: 'nairobi county',
      );
      expect(inNairobi.headline, contains('250'));
      expect(inNairobi.headline, contains('4,000'));
      expect(inNairobi.notes.first, startsWith('Same-day delivery in Nairobi'));

      final DeliveryPromise atCoast = deliveryPromise(
        quote: _flatQuote,
        options: zoned,
        subtotalKes: 3500,
        county: 'Mombasa',
      );
      expect(atCoast.headline, contains('600'));
      expect(
        atCoast.notes.where((String n) => n.startsWith('Same-day')),
        isEmpty,
      );
    });

    test('same-day is never promised once the cutoff has passed', () {
      final DeliveryPromise p = deliveryPromise(
        quote: _flatQuote,
        options: const DeliveryOptions(
          flatFeeKes: 300,
          zones: <DeliveryZone>[
            DeliveryZone(
              id: 'z1',
              name: 'Nairobi',
              counties: <String>['Nairobi'],
              feeKes: 250,
              sameDayAvailable: true,
              sameDayCutoff: '12:00',
            ),
          ],
        ),
        subtotalKes: 3500,
        county: 'Nairobi',
      );
      expect(p.notes.where((String n) => n.startsWith('Same-day')), isEmpty);
    });
  });

  group('LensSummary on a bag line', () {
    const LensSummary later = LensSummary(
      visionId: 'v1',
      coatingIds: <String>['c1', 'c2'],
      visionName: 'Single vision',
      visionPriceKes: 2000,
      coatings: <({String name, num priceKes})>[],
      lensPriceKes: 2000,
      requiresPrescription: true,
      prescriptionOnFile: false,
      prescriptionLater: true,
    );

    test('rebuilds the ids-only body POST /cart/items takes', () {
      expect(later.selectionJson, <String, dynamic>{
        'visionId': 'v1',
        'coatingIds': <String>['c1', 'c2'],
        'prescriptionLater': true,
      });
      const LensSummary onFile = LensSummary(
        visionId: 'v1',
        prescriptionId: 'rx1',
        visionName: 'Single vision',
        visionPriceKes: 2000,
        coatings: <({String name, num priceKes})>[],
        lensPriceKes: 2000,
        requiresPrescription: true,
        prescriptionOnFile: true,
        prescriptionLater: false,
      );
      expect(onFile.selectionJson, <String, dynamic>{
        'visionId': 'v1',
        'coatingIds': <String>[],
        'prescriptionId': 'rx1',
      });
    });

    test('no undo body for a retired option or a missing id', () {
      const LensSummary retired = LensSummary(
        visionId: 'v1',
        visionName: 'Old',
        visionPriceKes: 0,
        coatings: <({String name, num priceKes})>[],
        lensPriceKes: 0,
        requiresPrescription: false,
        prescriptionOnFile: false,
        prescriptionLater: false,
        unavailable: true,
      );
      expect(retired.selectionJson, isNull);
      const LensSummary noId = LensSummary(
        visionName: 'Plano',
        visionPriceKes: 0,
        coatings: <({String name, num priceKes})>[],
        lensPriceKes: 0,
        requiresPrescription: false,
        prescriptionOnFile: false,
        prescriptionLater: false,
      );
      expect(noId.selectionJson, isNull);
    });

    test('power status chip text', () {
      expect(later.powerStatus, 'Power: send later');
      const LensSummary plano = LensSummary(
        visionName: 'Plano',
        visionPriceKes: 0,
        coatings: <({String name, num priceKes})>[],
        lensPriceKes: 0,
        requiresPrescription: false,
        prescriptionOnFile: false,
        prescriptionLater: false,
      );
      expect(plano.powerStatus, isNull);
    });
  });

  group('pickup branch on the order', () {
    test(
      'POST /checkout sends pickupBranchId only for branch collection',
      () async {
        final CapturingAdapter adapter = CapturingAdapter();
        final CheckoutRepository repo = CheckoutRepository(
          apiClientWith(adapter),
        );

        await repo.placeOrder(
          method: PaymentMethodOption.cod,
          address: _ship,
          delivery: DeliveryOption.pickup,
          pickupBranchId: 'b-westlands',
        );
        await repo.placeOrder(
          method: PaymentMethodOption.cod,
          address: _ship,
          delivery: DeliveryOption.delivery,
          pickupBranchId: 'b-westlands',
        );

        final Map<String, dynamic> pickup =
            adapter.requests[0].data as Map<String, dynamic>;
        final Map<String, dynamic> delivery =
            adapter.requests[1].data as Map<String, dynamic>;
        expect(adapter.requests[0].path, '/checkout');
        expect(pickup['deliveryOption'], 'pickup');
        expect(pickup['pickupBranchId'], 'b-westlands');
        expect(delivery.containsKey('pickupBranchId'), isFalse);
      },
    );

    test('the order reads the branch name back from shipping', () {
      final Order pickup = Order.fromJson(<String, dynamic>{
        'id': 'o1',
        'orderNumber': 'OPX-1',
        'status': 'received',
        'paymentStatus': 'pending',
        'totalKes': 3500,
        'items': <dynamic>[],
        'shipping': <String, dynamic>{
          'deliveryOption': 'pickup',
          'pickupBranchId': 'b1',
          'pickupBranchName': 'Westlands',
          'city': 'Collect at Westlands',
        },
      });
      expect(pickup.pickupBranchName, 'Westlands');

      final Order delivered = Order.fromJson(<String, dynamic>{
        'id': 'o2',
        'orderNumber': 'OPX-2',
        'status': 'received',
        'paymentStatus': 'pending',
        'totalKes': 3500,
        'items': <dynamic>[],
        'shipping': <String, dynamic>{
          'deliveryOption': 'delivery',
          'city': 'Nairobi',
        },
      });
      expect(delivered.pickupBranchName, isNull);
    });
  });

  group('chosen delivery', () {
    final SavedAddress home = const SavedAddress(
      id: 'home',
      isDefault: true,
      label: 'Home',
      shipping: _ship,
    );
    final SavedAddress work = const SavedAddress(
      id: 'work',
      isDefault: false,
      label: 'Work',
      shipping: _ship,
    );

    test(
      'the default address unless another was picked or a new one asked for',
      () {
        expect(
          chosenSavedAddress(const CheckoutState(), <SavedAddress>[
            work,
            home,
          ])?.id,
          'home',
        );
        expect(
          chosenSavedAddress(
            const CheckoutState(savedAddressId: 'work'),
            <SavedAddress>[work, home],
          )?.id,
          'work',
        );
        expect(
          chosenSavedAddress(
            const CheckoutState(newAddress: true),
            <SavedAddress>[work, home],
          ),
          isNull,
        );
      },
    );

    test('the sticky bar line for each way of getting it', () {
      final DeliveryChoiceSummary toHome = deliveryChoiceSummary(
        checkout: const CheckoutState(),
        saved: <SavedAddress>[home],
        options: DeliveryOptions.none,
      );
      expect(toHome.label, 'Deliver to');
      expect(toHome.value, contains('3 Ngong Rd'));

      final DeliveryChoiceSummary collect = deliveryChoiceSummary(
        checkout: const CheckoutState(
          delivery: DeliveryOption.pickup,
          branch: PickupBranch(id: 'w', name: 'Westlands'),
        ),
        saved: <SavedAddress>[home],
        options: DeliveryOptions.none,
      );
      expect(collect.label, 'Collect at');
      expect(collect.value, 'Optex Westlands');
    });
  });
}
