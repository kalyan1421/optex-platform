import 'dart:io';
import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/catalog/ui/widgets/product_image.dart';
import 'package:optex_mobile/features/try_on/data/face_tracker.dart';

void main() {
  group('product cut-outs', () {
    test('a shop photo maps to its bundled cut-out', () {
      expect(
        productCutoutAsset('https://shop.test/products/round-black/front.webp'),
        'assets/branding/cut_round-black_front.webp',
      );
      expect(
        productCutoutAsset(
          'https://x.supabase.co/storage/product-images/a.webp',
        ),
        isNull,
      );
    });

    test('every shop photo has one', () {
      final Directory shop = Directory('../web/public/products');
      for (final Directory d in shop.listSync().whereType<Directory>()) {
        for (final String view in <String>['front', 'angle']) {
          final String? asset = productCutoutAsset('${d.path}/$view.webp');
          expect(File(asset!).existsSync(), isTrue, reason: asset);
        }
      }
    });

    test('so does every sample photo', () {
      for (final File f
          in Directory('../web/public/seed')
              .listSync()
              .whereType<File>()
              .where((File f) => f.path.endsWith('.png'))) {
        final String? asset = productCutoutAsset(f.path);
        expect(File(asset!).existsSync(), isTrue, reason: asset);
      }
    });

    test('a black frame stands out from the dark tile', () {
      final double tile = productTile(Brightness.dark).computeLuminance();
      expect((tile + 0.05) / 0.05, greaterThan(3));
    });
  });

  group('eyesOnStill', () {
    const EyeObservation live = EyeObservation(
      eyeA: Offset(200, 500),
      eyeB: Offset(320, 510),
      yawDegrees: 12,
      pitchDegrees: -4,
    );

    test('un-mirrors the front camera and scales to the still', () {
      final EyeObservation e = eyesOnStill(
        live,
        preview: const Size(720, 1280),
        still: const Size(1080, 1920),
        mirrored: true,
      );
      expect(e.eyeA, const Offset(780, 750));
      expect(e.eyeB, const Offset(600, 765));
      expect(e.yawDegrees, -12);
      expect(e.pitchDegrees, -4);
    });

    test('a wider still shows more at the sides only', () {
      final EyeObservation e = eyesOnStill(
        live,
        preview: const Size(720, 1280),
        still: const Size(960, 1280),
        mirrored: false,
      );
      expect(e.eyeA, const Offset(320, 500));
      expect(e.yawDegrees, 12);
    });
  });
}
