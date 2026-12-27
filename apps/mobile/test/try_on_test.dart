import 'dart:io';
import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/router/routes.dart';
import 'package:optex_mobile/core/router/web_links.dart';
import 'package:optex_mobile/features/try_on/domain/frame_placement.dart';
import 'package:optex_mobile/features/try_on/domain/head_pose.dart';
import 'package:optex_mobile/features/try_on/domain/try_on_asset.dart';

const TryOnAsset _asset = TryOnAsset(
  slug: 'frame',
  mode: TryOnMode.cutout,
  src: '/products/frame/tryon.webp',
  width: 800,
  height: 200,
  eyeLine: 0.4,
);

void main() {
  group('overlayRect', () {
    const FramePose pose = FramePose(cx: 0, cy: 0, width: 400, angle: 0);

    test('centred horizontally, eye line on the origin', () {
      final Rect r = overlayRect(_asset, pose);
      expect(r.width, 400);
      expect(r.height, 100); // 800x200 aspect
      expect(r.left, -200);
      expect(r.top, closeTo(-40, 1e-9)); // eyeLine 0.4 of the height
    });

    test('size slider scales about the eye line', () {
      final Rect r = overlayRect(_asset, pose, scale: 1.25);
      expect(r.width, 500);
      expect(r.height, 125);
      expect(r.left, -250);
      expect(r.top, closeTo(-50, 1e-9));
    });

    test('offset is in units of the drawn width', () {
      final Rect r = overlayRect(
        _asset,
        pose,
        offset: const Offset(0.1, -0.05),
      );
      expect(r.left, closeTo(-200 + 40, 1e-9));
      expect(r.top, closeTo(-40 - 20, 1e-9));
    });
  });

  group('mapImagePoint', () {
    const Size canvas = Size(720, 1280);

    test('Android front camera (270°): rotated space, mirrored', () {
      final Offset p = mapImagePoint(
        const Offset(100, 300),
        imageSize: const Size(1280, 720), // delivered landscape
        canvasSize: canvas,
        rotationDegrees: 270,
        isIOS: false,
        frontCamera: true,
      );
      expect(p, const Offset(620, 300));
    });

    test('Android 90°: rotated space, not mirrored', () {
      final Offset p = mapImagePoint(
        const Offset(100, 300),
        imageSize: const Size(1280, 720),
        canvasSize: canvas,
        rotationDegrees: 90,
        isIOS: false,
        frontCamera: false,
      );
      expect(p, const Offset(100, 300));
    });

    test('iOS front camera (90°): frame space as delivered, not mirrored', () {
      final Offset p = mapImagePoint(
        const Offset(360, 640),
        imageSize: const Size(360, 640),
        canvasSize: canvas,
        rotationDegrees: 90,
        isIOS: true,
        frontCamera: true,
      );
      expect(p, const Offset(720, 1280));
    });

    test('mirroring keeps the roll consistent with the screen', () {
      Offset map(Offset o) => mapImagePoint(
        o,
        imageSize: const Size(1280, 720),
        canvasSize: canvas,
        rotationDegrees: 270,
        isIOS: false,
        frontCamera: true,
      );
      // In image space the right-hand eye is lower; mirrored on screen it
      // becomes the left-hand eye, so the frame rolls the other way.
      final HeadPose p = HeadPose.fromEyes(
        map(const Offset(300, 500)),
        map(const Offset(400, 520)),
        yawDegrees: 0,
        pitchDegrees: 0,
        longSidePx: 1280,
      );
      expect(p.roll, lessThan(0));
      expect(isMirrored(270, frontCamera: true), isTrue);
      expect(isMirrored(90, frontCamera: true), isFalse);
    });
  });

  group('TryOnManifest.parse', () {
    test('parses entries in order', () {
      final TryOnManifest m = TryOnManifest.parse('''
{
  "b-frame": {"mode": "cutout", "src": "/products/b-frame/tryon.webp",
    "width": 800, "height": 222, "eyeLine": 0.414,
    "crop": {"x": 0.08, "y": 0.38, "w": 0.83, "h": 0.23}},
  "a-frame": {"mode": "multiply", "src": "/products/a-frame/front.webp",
    "width": 800, "height": 300, "eyeLine": 0.5,
    "crop": {"x": 0.1, "y": 0.2, "w": 0.8, "h": 0.4}}
}''');
      expect(m.slugs, <String>['b-frame', 'a-frame']);
      final TryOnAsset b = m['b-frame']!;
      expect(b.mode, TryOnMode.cutout);
      expect(b.src, '/products/b-frame/tryon.webp');
      expect(b.width, 800);
      expect(b.height, 222);
      expect(b.eyeLine, 0.414);
      expect(b.aspect, closeTo(222 / 800, 1e-12));
      final TryOnAsset a = m['a-frame']!;
      expect(a.mode, TryOnMode.multiply);
      expect(a.crop.x, 0.1);
      expect(a.crop.h, 0.4);
      expect(m.contains('a-frame'), isTrue);
      expect(m.contains('nope'), isFalse);
      expect(m.contains(null), isFalse);
    });

    test('skips entries that cannot be placed, keeps the rest', () {
      final TryOnManifest m = TryOnManifest.parse('''
{
  "ok": {"src": "/x.webp", "width": 10, "height": 5, "eyeLine": 0.5},
  "no-src": {"width": 10, "height": 5, "eyeLine": 0.5},
  "zero-width": {"src": "/x.webp", "width": 0, "height": 5, "eyeLine": 0.5},
  "bad-eye": {"src": "/x.webp", "width": 10, "height": 5, "eyeLine": 1.5},
  "bad-mode": {"mode": "hologram", "src": "/x.webp", "width": 10, "height": 5, "eyeLine": 0.5},
  "string-width": {"src": "/x.webp", "width": "10", "height": 5, "eyeLine": 0.5},
  "not-an-object": 42
}''');
      expect(m.slugs, <String>['ok']);
      // mode defaults to cutout, crop to the whole image.
      expect(m['ok']!.mode, TryOnMode.cutout);
      expect(m['ok']!.crop.w, 1);
    });

    test('malformed JSON or a non-object yields an empty manifest', () {
      expect(TryOnManifest.parse('{not json').isEmpty, isTrue);
      expect(TryOnManifest.parse('[]').isEmpty, isTrue);
    });

    test('bundled copy parses fully and matches the storefront', () {
      final String bundled = File('assets/tryon/tryon-manifest.json')
          .readAsStringSync();
      final TryOnManifest m = TryOnManifest.parse(bundled);
      expect(m.assets.length, greaterThan(0));
      for (final TryOnAsset a in m.assets.values) {
        expect(a.src, '/products/${a.slug}/tryon.webp');
      }
      final File web = File('../web/lib/tryon-manifest.json');
      if (web.existsSync()) {
        expect(
          bundled,
          web.readAsStringSync(),
          reason:
              'assets/tryon/tryon-manifest.json is out of date; '
              'see assets/tryon/README.md',
        );
      }
    });
  });

  test('storefront /try-on links open the try-on screen with the frame', () {
    expect(
      appRouteForPath('/try-on', query: 'product=frame-a'),
      '${Routes.tryOn}?product=frame-a',
    );
    expect(Routes.tryOnOf('a b'), '/try-on?product=a+b');
  });
}
