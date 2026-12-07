import 'package:flutter/widgets.dart';

import 'routes.dart';
import 'web_links.dart';

/// Normalises an incoming deep link into a path go_router can match.
///
/// The trap: in `optex://orders/abc`, `orders` is the URI **authority**, not
/// part of the path. `Uri.parse` yields `host: "orders", path: "/abc"`, and
/// go_router matches on `uri.path` alone — so the link routes to `/abc`, misses
/// every route, and lands on the error page. Every push-notification tap and
/// every shared product link would dead-end, which is exactly the failure that
/// is hardest to notice in testing because the OS hands the app the link
/// perfectly correctly.
///
/// `optex:///orders/abc` (three slashes, empty authority) already parses as
/// `path: "/orders/abc"` and needs no repair. Both forms are handled here so
/// that a link minted by hand, or by a server that did not get the memo, still
/// works.
///
/// Links the app *emits* should use the `optex:///` form — see
/// [buildDeepLink].
String normalizeDeepLink(Uri uri) {
  final String path = uri.path.startsWith('/') ? uri.path : '/${uri.path}';

  // Fold a non-empty authority back onto the front of the path.
  // `host`, not `authority`: authority carries any port or userinfo, so
  // `optex://orders:8080/123` would fold to `/orders:8080/123` and match
  // nothing. The app never mints that shape, but a server-generated push
  // payload is not under the client's control.
  final String merged = uri.host.isEmpty ? path : '/${uri.host}$path';

  final String collapsed = merged.replaceAll(RegExp('/+'), '/');
  final String trimmed = collapsed.length > 1 && collapsed.endsWith('/')
      ? collapsed.substring(0, collapsed.length - 1)
      : collapsed;

  return uri.hasQuery ? '$trimmed?${uri.query}' : trimmed;
}

/// Builds a link in the unambiguous three-slash form.
///
/// Use this everywhere the app or the API mints a link — notification payloads
/// (backend item B-1), share sheets, emails — so nothing depends on the
/// authority-folding repair above.
String buildDeepLink(String path) {
  final String p = path.startsWith('/') ? path : '/$path';
  return '${Routes.deepLinkScheme}://$p';
}

/// Resolves the route to open from a raw deep-link string.
///
/// Returns null when the link is unparseable or belongs to another scheme, so
/// callers can ignore it rather than navigating somewhere arbitrary.
String? routeForDeepLink(String? raw) {
  if (raw == null || raw.isEmpty) return null;

  final Uri? uri = Uri.tryParse(raw);
  if (uri == null) return null;

  // A bare path (how Flutter delivers `defaultRouteName`, and how Android
  // hands over a verified App Link). Storefront aliases such as `/profile` are
  // translated; anything else is passed through for go_router to match.
  if (!uri.hasScheme) {
    final String normalized = normalizeDeepLink(uri);
    final Uri parsed = Uri.parse(normalized);
    return appRouteForPath(parsed.path, query: parsed.query) ?? normalized;
  }

  // A verified storefront link (App Links / Universal Links).
  if (uri.scheme == 'https' || uri.scheme == 'http') {
    if (!isStorefrontHost(uri.host)) return null;
    // A storefront page the app has no screen for still opened the app, so
    // land on home rather than on the 404 page.
    return routeForWebLink(uri) ?? Routes.home;
  }

  if (uri.scheme != Routes.deepLinkScheme) return null;

  final String route = normalizeDeepLink(uri);
  return route == '/' ? null : route;
}

/// Intercepts platform deep links before go_router normalises them.
///
/// go_router matches on `uri.path` alone, which silently discards the
/// authority — so `optex://orders/123` arrives as `/123` and `optex://cart` as
/// the empty path, landing on home. [normalizeDeepLink] repairs that, but it
/// only helps if something applies it to the *incoming* link, which is what
/// this observer does.
///
/// It must be registered **before** the router creates its own observer,
/// because Flutter dispatches `didPushRouteInformation` in registration order
/// and stops at the first observer that returns true. Registering it in `main`,
/// ahead of the first `routerProvider` read, is what guarantees that.
class DeepLinkObserver with WidgetsBindingObserver {
  DeepLinkObserver(this._navigate);

  final void Function(String route) _navigate;

  @override
  Future<bool> didPushRouteInformation(
    RouteInformation routeInformation,
  ) async {
    final Uri uri = routeInformation.uri;

    // Claim our own scheme, storefront https links (App Links / Universal
    // Links, which iOS delivers as the full URL), and bare paths in the
    // storefront's vocabulary (how Android delivers an App Link). Anything
    // else is left for go_router.
    final String? route = switch (uri.scheme) {
      Routes.deepLinkScheme => routeForDeepLink(uri.toString()),
      'https' || 'http' => routeForDeepLink(uri.toString()),
      '' => appRouteForPath(uri.path, query: uri.query),
      _ => null,
    };
    if (route == null) return false;

    _navigate(route);
    return true;
  }
}

/// The route a cold start should open, from the launch URI.
///
/// `didPushRouteInformation` never fires for the link that launched the
/// process, so the cold-start case has to be read separately.
///
/// Returns null for a plain launch (`/`) and for a bare path the app does not
/// know, so the router keeps its usual behaviour. A non-null result is meant
/// to be passed with `overridePlatformDefaultLocation: true`: go_router would
/// otherwise prefer the raw platform value — `optex://orders/1` parses as path
/// `/1`, and the storefront's `/profile` matches nothing.
String? initialRouteFromLaunch(String defaultRouteName) {
  if (defaultRouteName.isEmpty || defaultRouteName == '/') return null;
  final Uri? uri = Uri.tryParse(defaultRouteName);
  if (uri == null) return null;
  if (!uri.hasScheme) {
    final String route = normalizeDeepLink(uri);
    final Uri parsed = Uri.parse(route);
    final String? mapped = appRouteForPath(parsed.path, query: parsed.query);
    return mapped == null || mapped == Routes.home ? null : mapped;
  }
  final String? route = routeForDeepLink(defaultRouteName);
  return route == Routes.home ? null : route;
}
