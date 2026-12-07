import 'dart:io';
import 'dart:math' as math;
import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/router/routes.dart';
import 'package:optex_mobile/core/router/web_links.dart';
import 'package:optex_mobile/features/try_on/domain/frame_placement.dart';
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
  group('poseFromEyes', () {
    test('level eyes: centre between them, web span rule, no roll', () {
      final FramePose p = poseFromEyes(
        const Offset(100, 200),
        const Offset(200, 200),
      );
      expect(p.cx, 150);
      expect(p.cy, 200);
      expect(p.angle, 0);
      // 100 px between eye centres -> 143 px outer-corner span -> x1.6.
      expect(
        p.width,
        closeTo(100 * kOuterSpanPerEyeCentreSpan * kFrameToEyeSpan, 1e-9),
      );
    });

    test('argument order does not matter (screen-left eye first)', () {
      final FramePose a = poseFromEyes(
        const Offset(100, 210),
        const Offset(200, 190),
      );
      final FramePose b = poseFromEyes(
        const Offset(200, 190),
        const Offset(100, 210),
      );
      expect(a.angle, closeTo(b.angle, 1e-12));
      expect(a.width, closeTo(b.width, 1e-12));
      expect(a.cx, b.cx);
      expect(a.cy, b.cy);
    });

    test('roll follows the eye line (canvas y down = clockwise)', () {
      final FramePose p = poseFromEyes(
        const Offset(0, 0),
        const Offset(100, 100),
      );
      expect(p.angle, closeTo(math.pi / 4, 1e-12));
      expect(
        p.width,
        closeTo(
          math.sqrt2 * 100 * kOuterSpanPerEyeCentreSpan * kFrameToEyeSpan,
          1e-9,
        ),
      );
    });

    test('yaw widens the projected span back to the frontal size', () {
      final FramePose frontal = poseFromEyes(
        const Offset(0, 0),
        const Offset(100, 0),
      );
      // Turned 60°: the 2D span halves; the pose should not shrink.
      final FramePose turned = poseFromEyes(
        const Offset(0, 0),
        const Offset(50, 0),
        yawDegrees: 60,
      );
      expect(turned.width, closeTo(frontal.width, 1e-9));
      // Sign of yaw is irrelevant.
      final FramePose turnedOther = poseFromEyes(
        const Offset(0, 0),
        const Offset(50, 0),
        yawDegrees: -60,
      );
      expect(turnedOther.width, closeTo(turned.width, 1e-9));
    });

    test('yaw correction is capped', () {
      final FramePose extreme = poseFromEyes(
        const Offset(0, 0),
        const Offset(10, 0),
        yawDegrees: 89,
      );
      expect(
        extreme.width,
        closeTo(
          10 * kOuterSpanPerEyeCentreSpan * kFrameToEyeSpan / kMinYawCosine,
          1e-9,
        ),
      );
    });
  });

  group('smoothPose', () {
    const FramePose a = FramePose(cx: 0, cy: 0, width: 100, angle: 0);
    const FramePose b = FramePose(cx: 100, cy: 50, width: 200, angle: 0.2);

    test('first sample passes through', () {
      expect(identical(smoothPose(null, b), b), isTrue);
    });

    test('moves k of the way to the new sample (web k = 0.45)', () {
      final FramePose s = smoothPose(a, b);
      expect(s.cx, closeTo(45, 1e-9));
      expect(s.cy, closeTo(22.5, 1e-9));
      expect(s.width, closeTo(145, 1e-9));
      expect(s.angle, closeTo(0.09, 1e-9));
    });

    test('blends the angle the short way round', () {
      const FramePose p = FramePose(cx: 0, cy: 0, width: 1, angle: 3.1);
      const FramePose n = FramePose(cx: 0, cy: 0, width: 1, angle: -3.1);
      final FramePose s = smoothPose(p, n, k: 0.5);
      // Halfway along the short arc through pi, not through 0.
      expect(s.angle.abs(), greaterThan(3.1));
    });
  });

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
      final FramePose p = poseFromEyes(
        map(const Offset(300, 500)),
        map(const Offset(400, 520)),
      );
      expect(p.angle, lessThan(0));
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
