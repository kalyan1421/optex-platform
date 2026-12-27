import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/painting.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/try_on/data/frame_3d_painter.dart';
import 'package:optex_mobile/features/try_on/domain/frame_model.dart';
import 'package:optex_mobile/features/try_on/domain/frame_placement.dart';
import 'package:optex_mobile/features/try_on/domain/head_pose.dart';
import 'package:optex_mobile/features/try_on/domain/try_on_asset.dart';

const double _deg = math.pi / 180;

HeadPose _pose({double yaw = 0, double pitch = 0, double roll = 0}) => HeadPose(
  eyes: const Offset(300, 200),
  pxPerMm: 2,
  yaw: yaw * _deg,
  pitch: pitch * _deg,
  roll: roll * _deg,
  distanceMm: 450,
);

Map<String, FrameModel> _models() => FrameModel.parseAll(
  File('assets/branding/tryon_frames.json').readAsStringSync(),
);

Future<ui.Image> _image(String path) async {
  final ui.Codec codec = await ui.instantiateImageCodec(
    await File(path).readAsBytes(),
  );
  return (await codec.getNextFrame()).image;
}

void main() {
  group('HeadPose.fromEyes', () {
    HeadPose from(Offset a, Offset b, {double yaw = 0, double pitch = 0}) =>
        HeadPose.fromEyes(
          a,
          b,
          yawDegrees: yaw,
          pitchDegrees: pitch,
          longSidePx: 1280,
        );

    test('level eyes: between them, real scale, no tilt', () {
      final HeadPose p = from(const Offset(100, 200), const Offset(226, 200));
      expect(p.eyes, const Offset(163, 200));
      expect(p.pxPerMm, closeTo(2, 1e-9)); // 126 px over 63 mm
      expect(p.roll, 0);
      expect(
        p.flat.width,
        closeTo(126 * kOuterSpanPerEyeCentreSpan * kFrameToEyeSpan, 1e-9),
      );
    });

    test('argument order does not matter', () {
      const Offset a = Offset(100, 210);
      const Offset b = Offset(200, 190);
      expect(from(a, b).roll, closeTo(from(b, a).roll, 1e-12));
      expect(from(a, b).roll, lessThan(0));
    });

    // Put two eyes on a head turned a known way, then read the pose back.
    for (final (double yaw, double pitch, double roll)
        in const <(double, double, double)>[
          (30, 0, 0),
          (-40, 15, 10),
          (20, -20, -25),
        ]) {
      test('a head at $yaw/$pitch/$roll degrees reads back the same', () {
        final double x = kEyeDistanceMm / 2;
        final double y = yaw * _deg;
        final double q = pitch * _deg;
        final double r = roll * _deg;
        Offset eye(double side) {
          final double ex = side * x * math.cos(y);
          final double ey = side * x * math.sin(y) * math.sin(q);
          return Offset(
            300 + 2 * (ex * math.cos(r) - ey * math.sin(r)),
            200 + 2 * (ex * math.sin(r) + ey * math.cos(r)),
          );
        }

        final HeadPose p = from(eye(-1), eye(1), yaw: yaw, pitch: pitch);
        expect(p.pxPerMm, closeTo(2, 1e-9));
        expect(p.roll, closeTo(r, 1e-9));
        expect((p.eyes - const Offset(300, 200)).distance, lessThan(1e-9));
      });
    }

    test('a turn past what the detector can measure is held', () {
      final HeadPose p = from(Offset.zero, const Offset(10, 0), yaw: 89);
      expect(p.yaw, closeTo(kMaxYaw, 1e-12));
      expect(p.pxPerMm.isFinite, isTrue);
    });
  });

  group('Projector', () {
    test('turning right moves the nose to the right of the eyes', () {
      final Projector p = _pose(yaw: 30).projector();
      expect(p.project(0, 0, 25).dx, greaterThan(300));
    });

    test('looking up moves the nose up', () {
      expect(_pose(pitch: 20).projector().project(0, 0, 25).dy, lessThan(200));
    });

    test('its camera is the point the whole head is seen from', () {
      final HeadPose pose = _pose(yaw: 35, pitch: -12, roll: 8);
      final Projector p = pose.projector();
      final Point3 c = p.camera;
      // Anything on the line from the eyes to the camera lands on the eyes.
      final Offset o = p.project(c.x * 0.4, c.y * 0.4, c.z * 0.4);
      expect((o - pose.eyes).distance, lessThan(1e-6));
    });
  });

  group('hiddenByHead', () {
    test('turned right, the left arm shows and the right one is covered', () {
      final Point3 camera = _pose(yaw: 40).projector().camera;
      expect(hiddenByHead(const Point3(-77, 0, -40), camera), isFalse);
      expect(hiddenByHead(const Point3(77, 0, -70), camera), isTrue);
    });
  });

  group('HeadPoseSteadier', () {
    test('a still face with a trembling reading hardly moves', () {
      final HeadPoseSteadier s = HeadPoseSteadier();
      final math.Random random = math.Random(1);
      double low = double.infinity;
      double high = -double.infinity;
      for (int i = 0; i < 90; i++) {
        final HeadPose p = s.next(
          HeadPose(
            eyes: Offset(300 + random.nextDouble() * 4, 200),
            pxPerMm: 2,
            yaw: (random.nextDouble() - 0.5) * 0.1,
            pitch: 0,
            roll: 0,
            distanceMm: 450,
          ),
          Duration(milliseconds: 33 * i),
        );
        if (i < 30) continue;
        low = math.min(low, p.eyes.dx);
        high = math.max(high, p.eyes.dx);
      }
      expect(high - low, lessThan(2.2)); // from 4
    });

    test('a quick move is followed closely', () {
      final HeadPoseSteadier s = HeadPoseSteadier();
      late HeadPose p;
      double x = 0;
      for (int i = 0; i < 20; i++) {
        x = 100 + i * 20;
        p = s.next(
          HeadPose(
            eyes: Offset(x, 200),
            pxPerMm: 2,
            yaw: 0,
            pitch: 0,
            roll: 0,
            distanceMm: 450,
          ),
          Duration(milliseconds: 33 * i),
        );
      }
      expect(x - p.eyes.dx, lessThan(20)); // under one step behind
    });

    test('a face that comes back starts fresh', () {
      final HeadPoseSteadier s = HeadPoseSteadier()
        ..next(_pose(), Duration.zero);
      final HeadPose back = HeadPose(
        eyes: const Offset(900, 700),
        pxPerMm: 2,
        yaw: 0,
        pitch: 0,
        roll: 0,
        distanceMm: 450,
      );
      expect(s.next(back, const Duration(seconds: 2)).eyes.dx, 900);
    });
  });

  group('the bundled 3D parts', () {
    test('cover every frame that can be tried on', () {
      final TryOnManifest manifest = TryOnManifest.parse(
        File('assets/tryon/tryon-manifest.json').readAsStringSync(),
      );
      final Map<String, FrameModel> models = _models();
      expect(
        manifest.slugs.where((String s) => !models.containsKey(s)),
        isEmpty,
        reason: 'run tool/make_tryon_3d.py',
      );
      for (final MapEntry<String, FrameModel> e in models.entries) {
        expect(e.value.widthMm, inInclusiveRange(110, 160), reason: e.key);
        expect(e.value.eyeLine, inInclusiveRange(0.3, 0.6), reason: e.key);
        final String path = 'assets/branding/tryon_${e.key}';
        expect(File('$path.webp').existsSync(), isTrue, reason: e.key);
        expect(
          File('${path}_arm.webp').existsSync(),
          e.value.hasArm,
          reason: e.key,
        );
      }
    });

    test('a broken entry is left out, not fatal', () {
      expect(FrameModel.parseAll('{"a":{"aspect":1},"b":3}'), isEmpty);
      expect(FrameModel.parseAll('[]'), isEmpty);
    });

    test('a turned head shows an arm on the near side only', () async {
      final String slug = _models().keys.first;
      final FrameParts parts = FrameParts(
        front: await _image('assets/branding/tryon_$slug.webp'),
        arm: await _image('assets/branding/tryon_${slug}_arm.webp'),
        model: _models()[slug],
      );
      addTearDown(parts.dispose);

      Future<(int, int)> reach(double yaw) async {
        final ui.PictureRecorder recorder = ui.PictureRecorder();
        paintFrame3d(Canvas(recorder), parts, _pose(yaw: yaw));
        final ui.Image out = await recorder.endRecording().toImage(600, 400);
        final ByteData px = (await out.toByteData())!;
        out.dispose();
        int left = 600;
        int right = 0;
        for (int y = 0; y < 400; y++) {
          for (int x = 0; x < 600; x++) {
            if (px.getUint8((y * 600 + x) * 4 + 3) < 160) continue;
            left = math.min(left, x);
            right = math.max(right, x);
          }
        }
        return (300 - left, right - 300);
      }

      final (int l0, int r0) = await reach(0);
      expect((l0 - r0).abs(), lessThan(8)); // straight on: even
      final (int l, int r) = await reach(40);
      expect(l, greaterThan(r + 20));
      final (int l2, int r2) = await reach(-40);
      expect(r2, greaterThan(l2 + 20));
    });
  });
}
