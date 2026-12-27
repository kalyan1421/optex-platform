import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/features/try_on/domain/face_fit.dart';
import 'package:optex_mobile/features/try_on/domain/frame_model.dart';
import 'package:optex_mobile/features/try_on/domain/head_pose.dart';
import 'package:optex_mobile/features/try_on/domain/try_on_asset.dart';
import 'package:optex_mobile/features/try_on/try_on_strings.dart';
import 'package:optex_mobile/features/try_on/ui/widgets/frame_carousel.dart';
import 'package:optex_mobile/features/try_on/ui/widgets/try_on_tools.dart';

/// An oval face [wide] and [tall] eye distances, turned by [roll].
FaceMeasure? _oval({
  double wide = 2,
  double tall = 2.5,
  double roll = 0,
  double unit = 100,
}) {
  Offset turn(Offset p) => Offset(
    300 + p.dx * math.cos(roll) - p.dy * math.sin(roll),
    400 + p.dx * math.sin(roll) + p.dy * math.cos(roll),
  );
  return FaceMeasure.fromOutline(
    <Offset>[
      for (int i = 0; i < 36; i++)
        turn(
          Offset(
            wide / 2 * unit * math.sin(i * math.pi / 18),
            // Eyes sit above the middle of the outline.
            (0.35 - tall / 2 * math.cos(i * math.pi / 18)) * unit,
          ),
        ),
    ],
    turn(Offset(-unit / 2, 0)),
    turn(Offset(unit / 2, 0)),
  );
}

FrameModel _frame(double mm, {bool sized = true}) => FrameModel(
  aspect: 0.3,
  widthMm: mm,
  sized: sized,
  hingeTop: 0.1,
  hingeBottom: 0.3,
  hasArm: false,
  lenses: const <List<Offset>>[],
);

void main() {
  test('a face measures the same near, far and tilted', () {
    final FaceMeasure a = _oval()!;
    for (final FaceMeasure b in <FaceMeasure>[
      _oval(unit: 40)!,
      _oval(roll: 0.4)!,
    ]) {
      expect(b.cheeks, closeTo(a.cheeks, 0.02));
      expect(b.length, closeTo(a.length, 0.02));
    }
    // 2 eye distances of 63 mm, and a little for lying behind the eyes.
    expect(a.widthMm(63), closeTo(137, 3));
  });

  test('something that is not a face is not measured', () {
    expect(
      FaceMeasure.fromOutline(
        const <Offset>[],
        Offset.zero,
        const Offset(9, 0),
      ),
      isNull,
    );
    expect(_oval(wide: 6), isNull);
  });

  test('one bad look does not move the median', () {
    final FaceMeasure m = FaceMeasure.median(<FaceMeasure>[
      _oval()!,
      _oval()!,
      _oval(wide: 2.6)!,
    ])!;
    expect(m.cheeks, closeTo(_oval()!.cheeks, 0.001));
  });

  test('a longer face reads as long, a short one as round', () {
    expect(_oval(tall: 3.2)!.shape, FaceShape.long);
    expect(_oval(tall: 2.1)!.shape, FaceShape.round);
  });

  test('fit falls as the frame leaves the width of the face', () {
    expect(FrameFit.of(_frame(138), 138)!.level, FitLevel.best);
    expect(FrameFit.of(_frame(145), 137)!.level, FitLevel.good);
    expect(FrameFit.of(_frame(150), 132)!.level, FitLevel.tooWide);
    expect(FrameFit.of(_frame(126), 142)!.level, FitLevel.tooNarrow);
    expect(FrameFit.of(_frame(138, sized: false), 138), isNull);
  });

  test('similar keeps the shape, recommended keeps what fits', () {
    const List<String> all = <String>['a-round-x', 'b-square', 'c-round'];
    expect(similarFrames(all, 'c-round'), <String>['c-round', 'a-round-x']);
    final FaceMeasure face = _oval()!;
    final double w = face.widthMm(63);
    expect(
      recommendedFrames(
        all,
        <String, FrameModel>{
          'a-round-x': _frame(w * 1.05),
          'b-square': _frame(w),
          'c-round': _frame(w * 1.3),
        },
        face,
        63,
      ),
      <String>['b-square', 'a-round-x'],
    );
  });

  test('every bundled frame names its shape', () {
    for (final String s in FrameModel.parseAll(
      File('assets/branding/tryon_frames.json').readAsStringSync(),
    ).keys) {
      expect(frameShapeOf(s), isNotNull, reason: s);
    }
    expect(frameShapeOf('full-rim-rectangle-classic-round-co'), 'rectangle');
  });

  test('a wider pupil distance draws the frame smaller on the same face', () {
    HeadPose pose(double pd) => HeadPose.fromEyes(
      const Offset(100, 100),
      const Offset(200, 100),
      yawDegrees: 0,
      pitchDegrees: 0,
      longSidePx: 1000,
      eyeDistanceMm: pd,
    );
    expect(pose(70).pxPerMm, lessThan(pose(60).pxPerMm));
    expect(pose(70).flat.width, closeTo(pose(60).flat.width, 0.001));
  });

  Widget host(Widget child) => MaterialApp(
    home: Scaffold(
      body: Align(alignment: Alignment.topLeft, child: child),
    ),
  );

  testWidgets('tools scroll on a short phone, and only tools that can run do', (
    WidgetTester tester,
  ) async {
    int taps = 0;
    await tester.pumpWidget(
      host(
        SizedBox(
          height: 150,
          child: ToolRail(
            tools: <TryOnTool>[
              const TryOnTool(icon: Icons.share, label: 'Share', onTap: null),
              for (int i = 0; i < 5; i++)
                TryOnTool(
                  icon: Icons.star,
                  label: 'Tool $i',
                  onTap: (_) => taps++,
                ),
            ],
          ),
        ),
      ),
    );
    await tester.tap(find.text('Share'));
    expect(taps, 0);
    await tester.ensureVisible(find.text('Tool 4'));
    await tester.tap(find.text('Tool 4'));
    expect(taps, 1);
    expect(tester.takeException(), isNull);
  });

  testWidgets('each frame shows its fit, or that its size is not listed', (
    WidgetTester tester,
  ) async {
    final TryOnManifest all = TryOnManifest.parse(
      File('assets/tryon/tryon-manifest.json').readAsStringSync(),
    );
    final List<TryOnAsset> two = all.assets.values.take(2).toList();
    await tester.pumpWidget(
      host(
        FrameCarousel(
          assets: two,
          selected: two.first.slug,
          onSelected: (_) {},
          bundled: two.map((TryOnAsset a) => a.slug).toSet(),
          fits: <String, FrameFit>{
            two.first.slug: const FrameFit(91, FitLevel.best),
          },
        ),
      ),
    );
    expect(find.text('Best fit 91%'), findsOneWidget);
    expect(find.text(TryOnStrings.sizeNotListed), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('the fit sheet reports changes and resets', (
    WidgetTester tester,
  ) async {
    FitSettings now = const FitSettings(eyeDistanceMm: 70);
    await tester.pumpWidget(
      host(
        Builder(
          builder: (BuildContext context) => TextButton(
            onPressed: () => showFitSheet(
              context,
              settings: now,
              onChanged: (FitSettings s) => now = s,
            ),
            child: const Text('open'),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    expect(find.text('70 mm'), findsOneWidget);
    await tester.tap(find.text(TryOnStrings.reset));
    await tester.pump();
    expect(now.eyeDistanceMm, 63);
    expect(find.text('63 mm'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
