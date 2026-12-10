/// Home delivery, branch pickup, or a pickup station (`CheckoutDeliveryOption`).
///
/// The fee is the server's: `place_order` prices it (flat fee, or the
/// delivery zone's fee since SPEC-12 F). `delivery_options.dart` mirrors the
/// rule for display only. [station] is offered only when the server lists
/// active pickup stations.
enum DeliveryOption {
  delivery('delivery', 'Deliver to me'),
  pickup('pickup', 'Collect from a branch'),
  station('station', 'Pickup station');

  const DeliveryOption(this.wire, this.label);

  /// The exact string `CheckoutDto` expects.
  final String wire;
  final String label;
}

/// How the order will be paid for.
///
/// Cash on delivery is back (contract C8, owner decision 2026-12-07) behind the
/// server's `COD_ENABLED`. It is only offered when `GET /payments/config`
/// lists `cod`, so a server with it switched off never sees a COD checkout.
/// A COD order is placed as `received` / payment `pending` and never enters
/// the online payment flow.
enum PaymentMethodOption {
  cod(
    'cod',
    'Cash on delivery',
    'Pay when your order arrives — cash or M-Pesa to the rider.',
  ),
  mpesa(
    'mpesa',
    'M-Pesa',
    'Approve the prompt on your phone — you never leave the app.',
  ),
  pesapal(
    'pesapal',
    'Card, bank or mobile money',
    'Pay through Pesapal in a secure window.',
  );

  const PaymentMethodOption(this.wire, this.label, this.description);

  /// The exact string `CheckoutDto` expects.
  final String wire;
  final String label;
  final String description;

  /// True for the rails that collect money inside the app.
  bool get isOnline => this != PaymentMethodOption.cod;

  /// The online rails — what a placed, unpaid order can be paid with.
  static const List<PaymentMethodOption> online = <PaymentMethodOption>[
    PaymentMethodOption.mpesa,
    PaymentMethodOption.pesapal,
  ];

  /// The options to offer at checkout for a server [methods] list (wire
  /// names, server order — `cod` first when enabled, contract C8). Unknown
  /// names are ignored; an empty result falls back to [online].
  static List<PaymentMethodOption> forWireMethods(List<String> methods) {
    final List<PaymentMethodOption> out = <PaymentMethodOption>[
      for (final String wire in methods)
        ...PaymentMethodOption.values.where(
          (PaymentMethodOption o) => o.wire == wire,
        ),
    ];
    return out.isEmpty ? online : out;
  }

  /// Display name for a method read back off an order.
  static String labelForWire(String? wire) {
    switch (wire) {
      case 'mpesa':
        return 'M-Pesa';
      case 'pesapal':
        return 'Card / bank (Pesapal)';
      case 'cod':
        return 'Cash on delivery';
      default:
        return 'Not set';
    }
  }
}

/// A delivery address in the exact shape `ShippingAddressDto` validates.
class ShippingAddress {
  const ShippingAddress({
    required this.name,
    required this.phone,
    required this.address,
    required this.city,
    required this.county,
    this.postal,
  });

  final String name;
  final String phone;
  final String address;
  final String city;
  final String county;
  final String? postal;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'name': name,
    'phone': phone,
    'address': address,
    'city': city,
    'county': county,
    if (postal != null && postal!.trim().isNotEmpty) 'postal': postal!.trim(),
  };

  /// Reads `deliveryOption` out of an order's `shipping` jsonb.
  ///
  /// `place_order` writes it there alongside the address, which makes it a
  /// fact about the order rather than something to infer from the shipping fee
  /// being zero — an inference that would quietly break the day anyone runs a
  /// free-delivery promotion.
  static DeliveryOption? deliveryFromJson(dynamic raw) {
    if (raw is! Map) return null;
    final Object? value = raw['deliveryOption'];
    for (final DeliveryOption option in DeliveryOption.values) {
      if (option.wire == value) return option;
    }
    return null;
  }

  /// The branch a pickup order is collected from, by name. Read from
  /// `pickupBranchName`, which the server stores with the branch id; older
  /// orders only have the branch name in `city` (see
  /// [PickupBranch.toShipping]).
  static String? pickupBranchNameFromJson(dynamic raw) {
    if (raw is! Map) return null;
    if (raw['deliveryOption'] != DeliveryOption.pickup.wire) return null;
    final Object? name = raw['pickupBranchName'] ?? raw['city'];
    return name is String && name.trim().isNotEmpty ? name.trim() : null;
  }

  /// Reads the `shipping` jsonb back off an order. Tolerant: the column also
  /// carries `deliveryOption`, and pickup orders store a branch's address.
  static ShippingAddress? fromJson(dynamic raw) {
    if (raw is! Map) return null;
    final Map<String, dynamic> json = <String, dynamic>{};
    raw.forEach((dynamic k, dynamic v) => json[k.toString()] = v);
    final String name = json['name'] as String? ?? '';
    final String address = json['address'] as String? ?? '';
    if (name.isEmpty && address.isEmpty) return null;
    return ShippingAddress(
      name: name,
      phone: json['phone'] as String? ?? '',
      address: address,
      city: json['city'] as String? ?? '',
      county: json['county'] as String? ?? '',
      postal: json['postal'] as String?,
    );
  }

  /// Single-line rendering for summaries.
  String get oneLine => <String>[
    address,
    city,
    county,
    postal ?? '',
  ].map((String s) => s.trim()).where((String s) => s.isNotEmpty).join(', ');
}

/// A saved address (`GET /addresses`).
///
/// The addresses endpoint returns raw rows, so this one model is snake_case
/// where the rest of the API is camelCase. Its fields deliberately match
/// [ShippingAddress] so a saved row drops straight into a checkout payload.
class SavedAddress {
  const SavedAddress({
    required this.id,
    required this.shipping,
    required this.isDefault,
    this.label,
  });

  final String id;
  final ShippingAddress shipping;
  final bool isDefault;
  final String? label;

  String get title =>
      (label != null && label!.trim().isNotEmpty) ? label! : shipping.name;

  factory SavedAddress.fromJson(Map<String, dynamic> json) => SavedAddress(
    id: json['id'] as String? ?? '',
    label: json['label'] as String?,
    isDefault: json['is_default'] as bool? ?? false,
    shipping: ShippingAddress(
      name: json['name'] as String? ?? '',
      phone: json['phone'] as String? ?? '',
      address: json['address'] as String? ?? '',
      city: json['city'] as String? ?? '',
      county: json['county'] as String? ?? '',
      postal: json['postal'] as String?,
    ),
  );
}

/// Which saved address checkout should start from: the customer's default,
/// else the one they used last (when it still exists), else the newest.
/// Null when there are none.
SavedAddress? preferredSavedAddress(
  List<SavedAddress> addresses, {
  String? lastUsedId,
}) {
  if (addresses.isEmpty) return null;
  for (final SavedAddress a in addresses) {
    if (a.isDefault) return a;
  }
  if (lastUsedId != null) {
    for (final SavedAddress a in addresses) {
      if (a.id == lastUsedId) return a;
    }
  }
  return addresses.first;
}

/// A branch a customer can collect from (`GET /branches`).
///
/// Only the fields checkout needs. The branch-locator slice owns the full
/// model; repeating a handful of fields here is cheaper than a cross-slice
/// dependency on a screen that is being rebuilt in parallel.
class PickupBranch {
  const PickupBranch({
    required this.id,
    required this.name,
    this.address,
    this.town,
    this.phone,
    this.lat,
    this.lng,
    this.hours = const <int, ({String open, String close})>{},
  });

  final String id;
  final String name;
  final String? address;
  final String? town;
  final String? phone;
  final double? lat;
  final double? lng;

  /// Opening hours keyed by `DateTime.weekday` (1 = Monday). A weekday that
  /// is missing means closed that day, unless the map is empty, which means
  /// the branch has published no hours at all.
  final Map<int, ({String open, String close})> hours;

  bool get hasCoordinates => lat != null && lng != null;

  /// "Sarit Centre, Westlands" — whatever of address and town exists.
  String? get where {
    final String text = <String?>[address, town]
        .whereType<String>()
        .map((String s) => s.trim())
        .where((String s) => s.isNotEmpty)
        .toSet()
        .join(', ');
    return text.isEmpty ? null : text;
  }

  /// Today's hours for a picker row: "Open today 09:00–18:00", "Closed
  /// today", or null when the branch has not published hours.
  ///
  /// [now] is Nairobi wall-clock time (`nairobiWallClock`), not the phone's
  /// clock. [closure] is today's closure reason (a public holiday or a
  /// one-off closure), which overrides the weekly hours.
  String? todayLabel(DateTime now, {String? closure}) {
    if (closure != null) return 'Closed today · $closure';
    if (hours.isEmpty) return null;
    final ({String open, String close})? today = hours[now.weekday];
    if (today == null) return 'Closed today';
    return 'Open today ${today.open}–${today.close}';
  }

  static const List<String> _days = <String>[
    'mon',
    'tue',
    'wed',
    'thu',
    'fri',
    'sat',
    'sun',
  ];

  /// One day's hours. The branches table has carried both `["09:00",
  /// "18:00"]` and `{open, close}` over its life; either reads.
  static ({String open, String close})? _day(Object? raw) {
    String? open;
    String? close;
    if (raw is List && raw.length >= 2) {
      open = raw[0]?.toString();
      close = raw[1]?.toString();
    } else if (raw is Map) {
      open = raw['open']?.toString();
      close = raw['close']?.toString();
    }
    if (open == null || close == null || open.isEmpty || close.isEmpty) {
      return null;
    }
    return (open: open, close: close);
  }

  static double? _double(Object? v) => switch (v) {
    final num n => n.toDouble(),
    final String s => double.tryParse(s),
    _ => null,
  };

  factory PickupBranch.fromJson(Map<String, dynamic> json) {
    final Object? rawHours = json['hours'];
    final Map<int, ({String open, String close})> hours =
        <int, ({String open, String close})>{};
    if (rawHours is Map) {
      for (int i = 0; i < _days.length; i++) {
        final ({String open, String close})? day = _day(rawHours[_days[i]]);
        if (day != null) hours[i + 1] = day;
      }
    }
    return PickupBranch(
      id: json['id'] as String? ?? '',
      name: json['name'] as String? ?? 'Optex branch',
      address: json['address'] as String?,
      town: json['town'] as String?,
      phone: json['phone'] as String?,
      lat: _double(json['lat']),
      lng: _double(json['lng']),
      hours: hours,
    );
  }

  /// Builds the shipping payload for a pickup order.
  ///
  /// `ShippingAddressDto` is required for both delivery options, so a pickup
  /// order still records who is collecting and where from. The branch name
  /// fills the required city/county fields and the street detail goes in
  /// `address`, which is where fulfilment reads it. This mirrors the web
  /// checkout exactly; the two must agree or the same order looks different
  /// depending on where it was placed. The branch id travels separately as
  /// `pickupBranchId`, and the server stores it beside this text.
  ShippingAddress toShipping({required String name, required String phone}) =>
      ShippingAddress(
        name: name,
        phone: phone,
        address: (address != null && address!.trim().isNotEmpty)
            ? 'Collect at Optex ${this.name} — ${address!.trim()}'
            : 'Collect at Optex ${this.name}',
        city: this.name,
        county: this.name,
      );
}
