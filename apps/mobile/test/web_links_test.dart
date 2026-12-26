import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/router/deep_links.dart';
import 'package:optex_mobile/core/router/routes.dart';
import 'package:optex_mobile/core/router/web_links.dart';
import 'package:optex_mobile/features/engagement/data/push_service.dart';
import 'package:optex_mobile/features/engagement/domain/deep_link.dart';
import 'package:optex_mobile/features/engagement/domain/push_payload.dart';

/// The default OPTEX_WEB_URL host in tests (no --dart-define).
const String _host = 'optex-staging.vercel.app';

void main() {
  test('the storefront host comes from OPTEX_WEB_URL', () {
    expect(storefrontHost, _host);
    expect(isStorefrontHost(_host), isTrue);
    expect(isStorefrontHost('www.$_host'), isTrue);
    expect(isStorefrontHost('evil.example.com'), isFalse);
  });

  group('appRouteForPath', () {
    final Map<String, String?> cases = <String, String?>{
      '/': Routes.home,
      '/product/aviator-gold': '/product/aviator-gold',
      '/orders': Routes.orders,
      '/orders/abc': '/orders/abc',
      '/orders/abc/tracking': '/orders/abc/tracking',
      '/orders/abc/receipt': '/orders/abc/receipt',
      '/order-confirmation/abc': '/orders/abc',
      '/appointments': Routes.appointments,
      '/appointments/book': Routes.appointmentBooking,
      '/account': Routes.account,
      '/profile': Routes.account,
      '/profile/addresses': Routes.addresses,
      '/account/settings': Routes.settings,
      '/account-deletion': Routes.deleteAccount,
      '/wishlist': Routes.wishlist,
      '/branch-locator': Routes.branches,
      '/compare': Routes.compare,
      '/checkout': null,
      '/payment/pesapal/return': null,
      '/totally-unknown': null,
    };
    cases.forEach((String path, String? expected) {
      test('$path -> $expected', () {
        expect(appRouteForPath(path), expected);
      });
    });

    test('a link with a broken % code is no page, not a crash', () {
      expect(appRouteForPath('/product/%FF'), isNull);
      expect(appRouteForPath('/product/%zz'), isNull);
    });

    test('keeps the query string and ignores a trailing slash', () {
      expect(appRouteForPath('/search', query: 'q=round'), '/search?q=round');
      expect(appRouteForPath('/product/x/'), '/product/x');
    });
  });

  group('routeForWebLink', () {
    test('translates a storefront URL', () {
      expect(
        routeForWebLink(Uri.parse('https://$_host/orders/o-1/tracking')),
        '/orders/o-1/tracking',
      );
      expect(
        routeForWebLink(Uri.parse('https://www.$_host/profile')),
        Routes.account,
      );
    });

    test('refuses another host', () {
      expect(
        routeForWebLink(Uri.parse('https://example.com/product/x')),
        isNull,
      );
    });
  });

  group('routeForDeepLink with App Links', () {
    test('a storefront https link becomes an app route', () {
      expect(
        routeForDeepLink('https://$_host/product/cat-eye'),
        '/product/cat-eye',
      );
    });

    test('an unclaimed storefront page falls back to home', () {
      expect(routeForDeepLink('https://$_host/about'), Routes.home);
    });

    test('a bare storefront alias is translated (Android delivers paths)', () {
      expect(routeForDeepLink('/order-confirmation/o-9'), '/orders/o-9');
    });

    test('custom scheme still works', () {
      expect(routeForDeepLink('optex://orders/o-1'), '/orders/o-1');
    });
  });

  group('initialRouteFromLaunch', () {
    test('a plain launch leaves the router alone', () {
      expect(initialRouteFromLaunch('/'), isNull);
      expect(initialRouteFromLaunch(''), isNull);
    });

    test('translates a cold-start App Link path', () {
      expect(initialRouteFromLaunch('/profile'), Routes.account);
      expect(
        initialRouteFromLaunch('/product/x?ref=share'),
        '/product/x?ref=share',
      );
    });

    test('translates a cold-start custom-scheme link', () {
      expect(initialRouteFromLaunch('optex://orders/o-1'), '/orders/o-1');
    });

    test('translates a cold-start storefront URL', () {
      expect(
        initialRouteFromLaunch('https://$_host/appointments'),
        Routes.appointments,
      );
    });

    test('an unknown bare path is left for go_router', () {
      expect(initialRouteFromLaunch('/nope'), isNull);
    });
  });

  group('notification links', () {
    test('DeepLinks.resolve accepts storefront URLs and aliases', () {
      expect(DeepLinks.resolve('https://$_host/orders/o-1'), '/orders/o-1');
      expect(DeepLinks.resolve('/profile'), Routes.account);
      expect(DeepLinks.resolve('https://example.com/promo'), isNull);
      // Unknown in-app paths still pass through unchanged.
      expect(DeepLinks.resolve('/shop?category=sun'), '/shop?category=sun');
    });

    test('type + id', () {
      expect(DeepLinks.forType('order', 'o-1'), '/orders/o-1');
      expect(DeepLinks.forType('order', null), Routes.orders);
      expect(DeepLinks.forType('appointment', 'a-1'), Routes.appointments);
      expect(DeepLinks.forType('product', 'aviator'), '/product/aviator');
      expect(DeepLinks.forType('prescription', 'p-1'), Routes.prescriptions);
      expect(DeepLinks.forType('mystery', 'x'), isNull);
    });
  });

  group('push payload routing', () {
    test('an explicit route wins over link', () {
      final PushPayload p = PushPayload.fromData(<String, dynamic>{
        'category': 'order',
        'route': '/orders/o-2/tracking',
        'link': '/orders/o-2',
      });
      expect(p.route, '/orders/o-2/tracking');
    });

    test('type + id when there is no link', () {
      final PushPayload p = PushPayload.fromData(<String, dynamic>{
        'type': 'order',
        'id': 'o-3',
      });
      expect(p.route, '/orders/o-3');
    });

    test('route/type/id survive the local-notification round trip', () {
      final PushPayload p = PushPayload.fromData(<String, dynamic>{
        'type': 'product',
        'id': 'round-black',
      });
      expect(PushPayload.decode(p.encode())?.route, '/product/round-black');
    });

    test('a tap that resolves nowhere opens the notification centre', () {
      expect(PushService.tapRouteFor(null), Routes.notifications);
      expect(
        PushService.tapRouteFor(
          PushPayload.fromData(<String, dynamic>{'category': 'offer'}),
        ),
        Routes.notifications,
      );
    });
  });
}
