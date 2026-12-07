/// `GET /payments/config` (contract C2, C8).
///
/// [mode] is `mock` (no provider is called at all), `sandbox` (provider test
/// environments) or `live`. Anything other than `live` means no real money
/// moves, and the app says so on checkout and confirmation.
class PaymentsConfig {
  const PaymentsConfig({
    required this.mode,
    required this.methods,
    this.promoCodes = false,
  });

  final String mode;

  /// Whether customers may enter promo codes (`PROMO_CODES_ENABLED` on the
  /// API). False unless the server says exactly `true` — there are no
  /// promotions at launch, and an unreadable config must not show the box.
  final bool promoCodes;

  /// Wire names in the server's order of preference, e.g.
  /// `['cod', 'mpesa', 'pesapal']`.
  final List<String> methods;

  bool get isLive => mode == 'live';
  bool get isMock => mode == 'mock';
  bool get codEnabled => methods.contains('cod');

  /// What the app assumes when the config cannot be read: the two online rails
  /// that have always existed, and nothing about test mode (no banner rather
  /// than a wrong one).
  static const PaymentsConfig fallback = PaymentsConfig(
    mode: 'live',
    methods: <String>['mpesa', 'pesapal'],
  );

  factory PaymentsConfig.fromJson(Map<String, dynamic> json) {
    final Object? rawMethods = json['methods'];
    final List<String> methods = rawMethods is List
        ? rawMethods.whereType<String>().toList(growable: false)
        : fallback.methods;
    final Object? mode = json['mode'];
    return PaymentsConfig(
      mode: mode is String && mode.isNotEmpty ? mode : 'live',
      methods: methods,
      promoCodes: json['promoCodes'] == true,
    );
  }
}
