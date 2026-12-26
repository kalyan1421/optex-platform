/// Order models, hand-written from `apps/api/src/modules/orders/dto/order-views.ts`.
///
/// Every `fromJson` is deliberately tolerant: a missing or wrongly-typed field
/// degrades to a sensible zero rather than throwing, because a single unexpected
/// null in one line item should not blank an entire order history screen.
library;

import '../../../core/models/address_parts.dart';
import '../../commerce/domain/lens_summary.dart';

/// The product summary joined onto an order line (`OrderItemView.product`).
class OrderItemProduct {
  const OrderItemProduct({
    required this.id,
    required this.slug,
    required this.name,
    this.brand,
    this.image,
  });

  final String id;
  final String slug;
  final String name;
  final String? brand;
  final String? image;

  factory OrderItemProduct.fromJson(Map<String, dynamic> json) =>
      OrderItemProduct(
        id: json['id'] as String? ?? '',
        slug: json['slug'] as String? ?? '',
        name: json['name'] as String? ?? 'Product',
        brand: json['brand'] as String?,
        image: json['image'] as String?,
      );
}

/// A single line on an order (`OrderItemView`).
///
/// `lineTotalKes` is the server's figure, not `unitPrice * quantity` computed
/// here — AGENTS.md rule 6.
class OrderItem {
  const OrderItem({
    required this.id,
    required this.productId,
    required this.quantity,
    required this.unitPriceKes,
    required this.lineTotalKes,
    this.lensOption,
    this.product,
    this.lens,
    this.lensPriceKes = 0,
  });

  final String id;
  final String productId;
  final int quantity;
  final num unitPriceKes;
  final num lineTotalKes;

  /// Free-form lens configuration the API stores as jsonb. Rendered as
  /// key/value pairs because SPEC-07's option schema has not landed yet.
  final Map<String, dynamic>? lensOption;
  final OrderItemProduct? product;

  /// The priced lens choice frozen at checkout (`OrderItemView.lens`); null
  /// for a frame sold as is.
  final LensSummary? lens;

  /// The lens part of [unitPriceKes] (`OrderItemView.lensPriceKes`).
  final num lensPriceKes;

  String get displayName => product?.name ?? 'Item no longer available';

  factory OrderItem.fromJson(Map<String, dynamic> json) => OrderItem(
    id: json['id'] as String? ?? '',
    productId: json['productId'] as String? ?? '',
    quantity: (json['quantity'] as num?)?.toInt() ?? 0,
    unitPriceKes: (json['unitPriceKes'] as num?) ?? 0,
    lineTotalKes: (json['lineTotalKes'] as num?) ?? 0,
    lensOption: json['lensOption'] is Map<String, dynamic>
        ? json['lensOption'] as Map<String, dynamic>
        : null,
    product: json['product'] is Map<String, dynamic>
        ? OrderItemProduct.fromJson(json['product'] as Map<String, dynamic>)
        : null,
    lens: LensSummary.fromJson(json['lens']),
    lensPriceKes: (json['lensPriceKes'] as num?) ?? 0,
  );
}

/// One line in the order history list (`OrderSummaryView.lines`): just enough
/// to say what was bought and with which lenses, without a detail request.
class OrderSummaryLine {
  const OrderSummaryLine({
    required this.name,
    required this.quantity,
    this.lens,
    this.lensPriceKes = 0,
  });

  final String name;
  final int quantity;
  final LensSummary? lens;
  final num lensPriceKes;

  factory OrderSummaryLine.fromJson(Map<String, dynamic> json) =>
      OrderSummaryLine(
        name: json['name'] as String? ?? 'Item',
        quantity: (json['quantity'] as num?)?.toInt() ?? 0,
        lens: LensSummary.fromJson(json['lens']),
        lensPriceKes: (json['lensPriceKes'] as num?) ?? 0,
      );
}

/// The `shipping` jsonb column, written verbatim from `ShippingAddressDto`.
///
/// Note the real key names: `address`, `city`, `county`, `postal` — NOT
/// `line1`/`line2`, which is what `apps/web`'s tracking page reads (and why its
/// address block renders half-empty).
///
/// `place_order` also writes `deliveryOption` into the same column, and a
/// branch-pickup checkout records `pickupBranchId` and the branch's name
/// beside it. All three are optional: older orders have none of them.
class ShippingDetails {
  const ShippingDetails({
    this.name,
    this.phone,
    this.address,
    this.city,
    this.county,
    this.postal,
    this.deliveryOption,
    this.pickupBranchId,
    this.pickupBranchName,
  });

  final String? name;
  final String? phone;
  final String? address;
  final String? city;
  final String? county;
  final String? postal;

  /// `delivery` | `pickup` | `station`, when checkout stored it.
  final String? deliveryOption;

  /// The branch a pickup order is collected from, when checkout stored it.
  final String? pickupBranchId;
  final String? pickupBranchName;

  bool get isEmpty => <String?>[
    name,
    phone,
    address,
    city,
    county,
    postal,
  ].every((String? v) => v == null || v.trim().isEmpty);

  /// Address lines, blanks dropped, ready to render one per row.
  List<String> get addressLines =>
      addressParts(<String?>[address, city, county, postal]);

  static ShippingDetails? fromJson(Object? raw) {
    if (raw is! Map) return null;
    String? str(String key) {
      final Object? v = raw[key];
      return v is String && v.trim().isNotEmpty ? v.trim() : null;
    }

    final ShippingDetails details = ShippingDetails(
      name: str('name'),
      phone: str('phone'),
      address: str('address'),
      city: str('city'),
      county: str('county'),
      postal: str('postal'),
      deliveryOption: str('deliveryOption'),
      pickupBranchId: str('pickupBranchId'),
      pickupBranchName: str('pickupBranchName') ?? str('branchName'),
    );
    return details.isEmpty && details.pickupBranchId == null ? null : details;
  }
}

/// The Optex branch a pickup order is collected from.
///
/// Read from what checkout stored, best source first: the branch id and name
/// it records today; otherwise the `Collect at Optex <branch> — <address>`
/// line every pickup order has carried in `address` since pickup launched.
/// Nothing here guesses a branch that the order does not name.
class BranchPickup {
  const BranchPickup({required this.name, this.branchId, this.address});

  final String name;
  final String? branchId;
  final String? address;

  static final RegExp _collectLine = RegExp(
    r'^Collect at Optex\s+(.+?)(?:\s+[—–-]\s+(.+))?$',
  );

  /// Null unless the order is a branch pickup.
  static BranchPickup? from({
    ShippingDetails? shipping,
    OrderDelivery? delivery,
  }) {
    if (shipping == null) return null;
    final String? address = shipping.address;
    final RegExpMatch? match = address == null
        ? null
        : _collectLine.firstMatch(address);
    final bool isPickup =
        delivery?.option == 'pickup' ||
        shipping.deliveryOption == 'pickup' ||
        shipping.pickupBranchId != null ||
        match != null;
    if (!isPickup) return null;

    final String? parsedName = match?.group(1)?.trim();
    final String? parsedAddress = match?.group(2)?.trim();
    final String name =
        shipping.pickupBranchName ??
        (parsedName != null && parsedName.isNotEmpty ? parsedName : null) ??
        shipping.city ??
        'your Optex branch';
    return BranchPickup(
      name: name,
      branchId: shipping.pickupBranchId,
      address: match != null
          ? (parsedAddress != null && parsedAddress.isNotEmpty
                ? parsedAddress
                : null)
          : address,
    );
  }
}

/// How the order is fulfilled (`OrderDetailView.delivery`, SPEC-12 F).
///
/// Absent on an API older than migration 0106: [OrderDelivery.fromJson]
/// returns null and the screens show what they showed before.
class OrderDelivery {
  const OrderDelivery({
    required this.option,
    this.zoneName,
    this.stationName,
    this.stationAddress,
    this.stationProvider,
    this.sameDay = false,
  });

  /// `delivery` (home), `pickup` (branch) or `station` (pickup station).
  final String option;
  final String? zoneName;
  final String? stationName;
  final String? stationAddress;
  final String? stationProvider;
  final bool sameDay;

  bool get isStation => option == 'station' && stationName != null;

  /// One line for the order detail and receipt, or null when there is
  /// nothing beyond the address to say.
  String? get summary {
    if (isStation) {
      final StringBuffer b = StringBuffer('Pickup station: $stationName');
      if (stationAddress != null) b.write(', $stationAddress');
      if (stationProvider != null) b.write(' ($stationProvider)');
      return b.toString();
    }
    if (sameDay) return 'Same-day delivery';
    return null;
  }

  static OrderDelivery? fromJson(Object? raw) {
    if (raw is! Map) return null;
    String? str(Object? v) =>
        v is String && v.trim().isNotEmpty ? v.trim() : null;
    final Object? zone = raw['zone'];
    final Object? station = raw['pickupStation'];
    return OrderDelivery(
      option: str(raw['option']) ?? 'delivery',
      zoneName: zone is Map ? str(zone['name']) : null,
      stationName: station is Map ? str(station['name']) : null,
      stationAddress: station is Map ? str(station['address']) : null,
      stationProvider: station is Map ? str(station['provider']) : null,
      sameDay: raw['sameDay'] == true,
    );
  }
}

/// Compact order row from `GET /orders` (`OrderSummaryView`).
class OrderSummary {
  const OrderSummary({
    required this.id,
    required this.orderNumber,
    required this.status,
    required this.paymentStatus,
    required this.totalKes,
    required this.discountKes,
    required this.itemCount,
    this.paymentMethod,
    this.createdAt,
    this.expiresAt,
    this.refundedKes = 0,
    this.image,
    this.lines = const <OrderSummaryLine>[],
  });

  final String id;
  final String orderNumber;

  /// Raw `order_status` enum value. Never interpreted into a timeline position
  /// here — that is the tracking endpoint's job (SPEC-11 P0-5).
  final String status;
  final String paymentStatus;
  final String? paymentMethod;
  final num totalKes;
  final num discountKes;
  final int itemCount;
  final DateTime? createdAt;

  /// Payment deadline for a `pending_payment` order (contract C5); null
  /// otherwise.
  final DateTime? expiresAt;

  /// Total of manual refunds staff recorded against the order (wave 4);
  /// 0 when none. Shown as "Refunded KES X".
  final num refundedKes;

  /// The first line's first product image, as a raw stored path (resolve it
  /// like any product image). Only `GET /orders` sets it.
  final String? image;

  /// Each line's name, quantity and lens choice. Only `GET /orders` sets it.
  final List<OrderSummaryLine> lines;

  bool get isCancelled => status == 'cancelled';
  bool get isCashOnDelivery => paymentMethod == 'cod';
  bool get hasRefund => refundedKes > 0;

  /// Cash is still to be handed over. Not once any of it came back: the money
  /// of a refunded order was paid, and must not be asked for again.
  bool get owesCash =>
      isCashOnDelivery &&
      !isCancelled &&
      !const <String>{
        'paid',
        'partially_refunded',
        'refunded',
      }.contains(paymentStatus);

  /// Still payable online: unpaid, `pending_payment`, not COD, and not past
  /// its deadline. The server is the authority (409 ORDER_NOT_PAYABLE); this
  /// only decides whether to offer the button.
  bool canPayNow({DateTime? now}) =>
      status == 'pending_payment' &&
      paymentStatus != 'paid' &&
      !isCashOnDelivery &&
      (expiresAt == null || expiresAt!.isAfter(now ?? DateTime.now()));

  factory OrderSummary.fromJson(Map<String, dynamic> json) => OrderSummary(
    id: json['id'] as String? ?? '',
    orderNumber: json['orderNumber'] as String? ?? '',
    status: json['status'] as String? ?? 'unknown',
    paymentStatus: json['paymentStatus'] as String? ?? 'unknown',
    paymentMethod: json['paymentMethod'] as String?,
    totalKes: (json['totalKes'] as num?) ?? 0,
    discountKes: (json['discountKes'] as num?) ?? 0,
    itemCount: (json['itemCount'] as num?)?.toInt() ?? 0,
    createdAt: parseDate(json['createdAt']),
    expiresAt: parseDate(json['expiresAt']),
    refundedKes: (json['refundedKes'] as num?) ?? 0,
    image: json['image'] is String ? json['image'] as String : null,
    lines: (json['lines'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<String, dynamic>>()
        .map(OrderSummaryLine.fromJson)
        .toList(growable: false),
  );

  static DateTime? parseDate(Object? raw) =>
      raw is String ? DateTime.tryParse(raw)?.toLocal() : null;
}

/// Full order from `GET /orders/:id` (`OrderDetailView`).
class OrderDetail extends OrderSummary {
  const OrderDetail({
    required super.id,
    required super.orderNumber,
    required super.status,
    required super.paymentStatus,
    required super.totalKes,
    required super.discountKes,
    required super.itemCount,
    required this.subtotalKes,
    required this.vatKes,
    required this.shippingKes,
    required this.items,
    super.paymentMethod,
    super.createdAt,
    super.expiresAt,
    super.refundedKes,
    this.promoCode,
    this.shipping,
    this.notes,
    this.paymentReference,
    this.delivery,
  });

  final num subtotalKes;
  final num vatKes;
  final num shippingKes;
  final String? promoCode;
  final ShippingDetails? shipping;
  final String? notes;
  final List<OrderItem> items;

  /// Proof of payment once paid (M-Pesa receipt, Pesapal code, `COD-…`).
  final String? paymentReference;

  /// Pickup station / same-day choice (SPEC-12 F); null on older APIs.
  final OrderDelivery? delivery;

  /// The branch this order is collected from, or null when it is delivered.
  BranchPickup? get branchPickup =>
      BranchPickup.from(shipping: shipping, delivery: delivery);

  factory OrderDetail.fromJson(Map<String, dynamic> json) {
    final List<OrderItem> items =
        (json['items'] as List<dynamic>? ?? const <dynamic>[])
            .whereType<Map<String, dynamic>>()
            .map(OrderItem.fromJson)
            .toList();

    return OrderDetail(
      id: json['id'] as String? ?? '',
      orderNumber: json['orderNumber'] as String? ?? '',
      status: json['status'] as String? ?? 'unknown',
      paymentStatus: json['paymentStatus'] as String? ?? 'unknown',
      paymentMethod: json['paymentMethod'] as String?,
      totalKes: (json['totalKes'] as num?) ?? 0,
      discountKes: (json['discountKes'] as num?) ?? 0,
      itemCount: (json['itemCount'] as num?)?.toInt() ?? 0,
      createdAt: OrderSummary.parseDate(json['createdAt']),
      expiresAt: OrderSummary.parseDate(json['expiresAt']),
      refundedKes: (json['refundedKes'] as num?) ?? 0,
      subtotalKes: (json['subtotalKes'] as num?) ?? 0,
      vatKes: (json['vatKes'] as num?) ?? 0,
      shippingKes: (json['shippingKes'] as num?) ?? 0,
      promoCode: json['promoCode'] as String?,
      shipping: ShippingDetails.fromJson(json['shipping']),
      notes: json['notes'] as String?,
      paymentReference: json['paymentReference'] is String
          ? json['paymentReference'] as String
          : null,
      delivery: OrderDelivery.fromJson(json['delivery']),
      items: items,
    );
  }
}
