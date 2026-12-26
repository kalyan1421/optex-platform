import '../env/app_env.dart';
import 'routes.dart';

/// Translates storefront URLs (App Links / Universal Links) into app routes.
///
/// The storefront and the app grew separate path vocabularies: the web has
/// `/profile`, `/order-confirmation/<id>`, `/orders/<id>/receipt` and
/// `/branch-locator`; the app has `/account`, `/orders/<id>` and `/branches`.
/// (`/orders/<id>/receipt` exists in both since SPEC-12 F.)
/// When the OS hands the app a verified `https://<storefront>/...` link it
/// arrives in the web's vocabulary, so it has to be mapped before go_router sees
/// it — otherwise a shared "my order" link opens the app on the 404 page.
///
/// Paths that are already app routes (`/product/<slug>`, `/appointments`,
/// `/account`) map to themselves, so this is safe to apply to anything.
///
/// The storefront host is the one baked in with `--dart-define=OPTEX_WEB_URL`
/// (see [AppEnv.webBaseUrl]). The Android intent filters and the iOS
/// associated-domains entitlement must name the same host — see the
/// "App Links / Universal Links" section of `apps/mobile/README.md`.

/// The storefront host the app claims links for, e.g. `optex.co.ke`.
String get storefrontHost => Uri.tryParse(AppEnv.webBaseUrl)?.host ?? '';

/// Whether [host] is the storefront (ignoring a leading `www.`).
bool isStorefrontHost(String host, {String? storefront}) {
  String bare(String h) => h.toLowerCase().startsWith('www.')
      ? h.toLowerCase().substring(4)
      : h.toLowerCase();
  final String expected = bare(storefront ?? storefrontHost);
  return expected.isNotEmpty && bare(host) == expected;
}

/// The app route for an `https://<storefront>/...` link, or null when [uri] is
/// not a storefront link or names a page the app has no screen for.
String? routeForWebLink(Uri uri, {String? storefront}) {
  if (uri.scheme != 'https' && uri.scheme != 'http') return null;
  if (!isStorefrontHost(uri.host, storefront: storefront)) return null;
  return appRouteForPath(uri.path, query: uri.query);
}

/// Maps a path in either vocabulary (storefront or app) to an app route.
///
/// Returns null for a path with no in-app equivalent, so the caller can fall
/// back (to home, or to leaving the link alone) instead of routing to a page
/// that does not exist.
String? appRouteForPath(String path, {String query = ''}) {
  final List<String> s;
  try {
    s = path
        .split('/')
        .where((String part) => part.isNotEmpty)
        .map(Uri.decodeComponent)
        .toList(growable: false);
  } on ArgumentError {
    return null; // A broken %-code: not a page we can name.
  } on FormatException {
    return null;
  }

  final String? route = switch (s) {
    [] => Routes.home,

    // Catalogue
    ['product', final String slug] => Routes.productOf(slug),
    ['category', final String slug] => Routes.categoryOf(slug),
    ['products', final String slug] => Routes.productOf(slug),
    // `/offers` and `/products/<slug>` are what the admin's notification form
    // suggests to staff.
    ['shop'] || ['products'] || ['offers', ...] => Routes.shop,
    ['search'] => Routes.search,
    ['compare'] => Routes.compare,
    ['try-on'] => Routes.tryOn,

    // Commerce + orders
    ['cart'] => Routes.cart,
    ['orders'] => Routes.orders,
    ['orders', final String id] => Routes.orderDetailOf(id),
    ['orders', final String id, 'tracking'] => Routes.orderTrackingOf(id),
    ['orders', final String id, 'confirmation'] => Routes.orderDetailOf(id),
    ['orders', final String id, 'receipt'] => Routes.orderReceiptOf(id),
    // The storefront's post-checkout page. In the app the confirmation screen
    // belongs to the checkout flow, so a link opens the order itself.
    ['order-confirmation', final String id] => Routes.orderDetailOf(id),

    // Clinical
    ['appointments', 'book'] => Routes.appointmentBooking,
    ['appointments', ...] => Routes.appointments,
    ['prescriptions', 'upload'] => Routes.prescriptionUpload,
    ['prescriptions', ...] => Routes.prescriptions,
    ['eye-care'] => Routes.eyeCare,

    // Account (the storefront calls it /profile)
    ['account'] || ['profile'] => Routes.account,
    ['account', 'profile'] || ['profile', 'security'] => Routes.profile,
    ['account', 'addresses'] || ['profile', 'addresses'] => Routes.addresses,
    ['account', 'wishlist'] || ['wishlist'] => Routes.wishlist,
    ['account', 'settings'] => Routes.settings,
    ['account', 'delete'] || ['account-deletion'] => Routes.deleteAccount,
    ['account', ...] => Routes.account,

    // Everything else the app has a screen for
    ['notifications'] => Routes.notifications,
    ['branches'] || ['branch-locator'] => Routes.branches,
    ['contact'] => Routes.contact,
    _ => null,
  };

  if (route == null) return null;
  return query.isEmpty ? route : '$route?$query';
}
