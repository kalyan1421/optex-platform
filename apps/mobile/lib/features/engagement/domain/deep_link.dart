import '../../../core/router/routes.dart';
import '../../../core/router/web_links.dart';

/// Turns a server-authored link or a push payload into an in-app route.
///
/// The API already writes links in the app's own path vocabulary —
/// `/orders/{id}/tracking` (orders.service.ts, cancellation.service.ts),
/// `/appointments` (appointments.service.ts, appointment-reminders.job.ts) and
/// a promotion's `target_url` defaulting to `/shop` (promotions.service.ts) —
/// all of which are spellings `Routes` already declares. So the common case is
/// pass-through validation, not translation.
class DeepLinks {
  const DeepLinks._();

  /// Resolves [raw] to a path `GoRouter` can be handed, or null when it is not
  /// an in-app destination.
  ///
  /// Accepts `optex://orders/{id}` (the custom scheme in `Routes`) and bare
  /// paths like `/orders/{id}/tracking`. An `http(s)` URL returns null on
  /// purpose: a promotion may point at a marketing page that has no in-app
  /// equivalent, and silently rewriting it to a route that does not exist would
  /// dump the customer on the 404 screen.
  static String? resolve(String? raw) {
    final String value = raw?.trim() ?? '';
    if (value.isEmpty) return null;

    final Uri? uri = Uri.tryParse(value);
    if (uri == null) return null;

    if (uri.scheme == Routes.deepLinkScheme) {
      // optex://orders/123 parses as host `orders`, path `/123`.
      final String path = uri.host.isEmpty
          ? uri.path
          : '/${uri.host}${uri.path}';
      return _withQuery(path, uri.query);
    }

    // A full storefront URL (`https://<OPTEX_WEB_URL host>/orders/<id>`) is
    // translated; any other site stays out of the app.
    if (uri.scheme == 'https' || uri.scheme == 'http') {
      return routeForWebLink(uri);
    }
    if (uri.hasScheme) return null;
    if (!value.startsWith('/')) return null;

    // Storefront aliases (`/profile`, `/order-confirmation/<id>`) become app
    // routes and app paths map to themselves. A page the app does not have
    // opens Home: staff type these links by hand, and a customer who taps a
    // notification should never land on "Page not found".
    return appRouteForPath(uri.path, query: uri.query) ?? Routes.home;
  }

  /// Builds a route from a `type` + `id` pair, the generic shape a sender can
  /// use instead of a link: `{type: 'order', id: '<uuid>'}`.
  ///
  /// For `product` the id is the product **slug** (product pages are addressed
  /// by slug). Unknown types return null.
  static String? forType(String? type, String? id) {
    final String t = type?.trim().toLowerCase() ?? '';
    final String i = id?.trim() ?? '';
    final bool hasId = i.isNotEmpty;
    return switch (t) {
      'order' ||
      'order_status' ||
      'order_update' => hasId ? Routes.orderDetailOf(i) : Routes.orders,
      'order_tracking' ||
      'tracking' => hasId ? Routes.orderTrackingOf(i) : Routes.orders,
      'appointment' || 'appointment_reminder' => Routes.appointments,
      'product' => hasId ? Routes.productOf(i) : Routes.shop,
      'category' => hasId ? Routes.categoryOf(i) : Routes.shop,
      'prescription' || 'prescriptions' => Routes.prescriptions,
      'offer' || 'promotion' => Routes.shop,
      'account' => Routes.account,
      'notification' || 'notifications' => Routes.notifications,
      _ => null,
    };
  }

  /// Builds a route from the identifiers a push payload carries, preferring the
  /// most specific one. Used when the sender gives ids rather than a link.
  static String? forEntity({
    String? orderId,
    String? appointmentId,
    String? productSlug,
  }) {
    if (orderId != null && orderId.isNotEmpty) {
      return Routes.orderDetailOf(orderId);
    }
    if (appointmentId != null && appointmentId.isNotEmpty) {
      return Routes.appointments;
    }
    if (productSlug != null && productSlug.isNotEmpty) {
      return Routes.productOf(productSlug);
    }
    return null;
  }

  static String _withQuery(String path, String query) {
    final String safePath = path.isEmpty ? Routes.home : path;
    return query.isEmpty ? safePath : '$safePath?$query';
  }
}
