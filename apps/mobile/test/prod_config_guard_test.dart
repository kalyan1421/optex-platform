import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/env/app_env.dart';
import 'package:optex_mobile/features/catalog/domain/catalog_image.dart';
import 'package:optex_mobile/features/legal/legal_links.dart';

void main() {
  group('prodConfigProblems', () {
    const String api = 'https://optex-api.onrender.com/api';
    const String supa = 'https://abc.supabase.co';
    const String web = 'https://optex-staging.vercel.app';

    test('a correct prod config passes', () {
      expect(
        prodConfigProblems(
          flavor: 'prod',
          apiBaseUrl: api,
          supabaseUrl: supa,
          webBaseUrl: web,
        ),
        isEmpty,
      );
    });

    test('dev and staging are never checked', () {
      for (final String flavor in <String>['dev', 'staging']) {
        expect(
          prodConfigProblems(
            flavor: flavor,
            apiBaseUrl: 'http://10.0.2.2:1111/api',
            supabaseUrl: 'http://10.0.2.2:54321',
          ),
          isEmpty,
        );
      }
    });

    test('the emulator defaults are rejected in prod', () {
      final List<String> problems = prodConfigProblems(
        flavor: 'prod',
        apiBaseUrl: 'http://10.0.2.2:1111/api',
        supabaseUrl: 'http://10.0.2.2:54321',
        webBaseUrl: web,
      );
      expect(
        problems.where((String p) => p.contains('API_BASE_URL')),
        hasLength(2),
      );
      expect(
        problems.where((String p) => p.contains('SUPABASE_URL')),
        hasLength(2),
      );
    });

    test('plain http and localhost are rejected in prod', () {
      expect(
        prodConfigProblems(
          flavor: 'prod',
          apiBaseUrl: 'http://optex-api.onrender.com/api',
          supabaseUrl: supa,
          webBaseUrl: web,
        ).single,
        contains('https'),
      );
      expect(
        prodConfigProblems(
          flavor: 'prod',
          apiBaseUrl: 'https://localhost/api',
          supabaseUrl: supa,
          webBaseUrl: web,
        ).single,
        contains('development host'),
      );
      expect(
        prodConfigProblems(
          flavor: 'prod',
          apiBaseUrl: api,
          supabaseUrl: supa,
          webBaseUrl: 'not a url',
        ).single,
        contains('OPTEX_WEB_URL'),
      );
    });

    test('a prod build without an explicit OPTEX_WEB_URL is rejected', () {
      expect(
        prodConfigProblems(
          flavor: 'prod',
          apiBaseUrl: api,
          supabaseUrl: supa,
          webBaseUrl: web,
          webBaseUrlDefined: false,
        ).single,
        contains('OPTEX_WEB_URL is not set'),
      );
      expect(
        prodConfigProblems(
          flavor: 'dev',
          apiBaseUrl: api,
          supabaseUrl: supa,
          webBaseUrlDefined: false,
        ),
        isEmpty,
      );
    });

    test('this test build (dev flavour) passes the startup assert', () {
      expect(AppEnv.assertReleaseConfig, returnsNormally);
    });
  });

  group('resolveMediaUrl / product images (C10)', () {
    const String base = 'https://shop.example';

    test('root-relative paths resolve against the storefront', () {
      expect(
        resolveMediaUrl('/products/aviator/front.webp', base: base),
        'https://shop.example/products/aviator/front.webp',
      );
      expect(
        resolveMediaUrl('/products/a.webp', base: 'https://shop.example/'),
        'https://shop.example/products/a.webp',
      );
    });

    test('absolute URLs pass through; blanks are null', () {
      expect(
        resolveMediaUrl('https://cdn.example/x.jpg', base: base),
        'https://cdn.example/x.jpg',
      );
      expect(
        resolveMediaUrl('//cdn.example/x.jpg', base: base),
        'https://cdn.example/x.jpg',
      );
      expect(resolveMediaUrl('  ', base: base), isNull);
      expect(resolveMediaUrl(null, base: base), isNull);
    });

    test('product resolver: storefront photos, seed paths, bucket keys', () {
      expect(
        resolveProductImageUrl('/products/aviator/angle.webp'),
        '${AppEnv.webBaseUrl}/products/aviator/angle.webp',
      );
      expect(
        resolveProductImageUrl('/seed/classic_aviator.png'),
        '${AppEnv.webBaseUrl}/seed/classic_aviator.png',
      );
      expect(
        resolveProductImageUrl('https://x.supabase.co/a.jpg'),
        'https://x.supabase.co/a.jpg',
      );
      expect(
        resolveProductImageUrl('abc/front.jpg'),
        contains('/storage/v1/object/public/product-images/abc/front.jpg'),
      );
    });

    test('legal links point at the storefront', () {
      expect(
        LegalPage.accountDeletion.uri.toString(),
        '${AppEnv.webBaseUrl}/account-deletion',
      );
      expect(
        webUri('/privacy', base: 'https://shop.example/').toString(),
        'https://shop.example/privacy',
      );
    });
  });
}
