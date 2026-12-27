import 'dart:convert';
import 'dart:ui';

/// What `tool/make_tryon_3d.py` measured on one frame's photos: enough to
/// build it in 3D. Positions are shares of the front picture's width and
/// height.
class FrameModel {
  const FrameModel({
    required this.aspect,
    required this.widthMm,
    required this.hingeTop,
    required this.hingeBottom,
    required this.hasArm,
    required this.lenses,
    this.sized = false,
  });

  /// Height over width of the front.
  final double aspect;
  final double widthMm;
  final double hingeTop;
  final double hingeBottom;
  final bool hasArm;

  /// Whether [widthMm] is the shop's own figure, not the usual width.
  final bool sized;

  /// Outline of each lens.
  final List<List<Offset>> lenses;

  double get heightMm => widthMm * aspect;

  /// Where the pupils sit, as a share of the height: a little above the
  /// middle of the lens, as an optician fits them.
  double get eyeLine {
    double top = 1;
    double bottom = 0;
    for (final Offset p in lenses.expand((List<Offset> l) => l)) {
      if (p.dy < top) top = p.dy;
      if (p.dy > bottom) bottom = p.dy;
    }
    return (top + bottom) / 2 - 3 / heightMm;
  }

  static FrameModel? fromJson(Object? raw) {
    if (raw is! Map<String, dynamic>) return null;
    try {
      final List<dynamic> hinge = raw['hinge'] as List<dynamic>;
      final FrameModel m = FrameModel(
        aspect: (raw['aspect'] as num).toDouble(),
        widthMm: (raw['widthMm'] as num).toDouble(),
        hingeTop: (hinge[0] as num).toDouble(),
        hingeBottom: (hinge[1] as num).toDouble(),
        hasArm: raw['arm'] == true,
        sized: raw['sized'] == true,
        lenses: <List<Offset>>[
          for (final dynamic lens in raw['lenses'] as List<dynamic>)
            <Offset>[
              for (final dynamic p in lens as List<dynamic>)
                Offset(
                  ((p as List<dynamic>)[0] as num).toDouble(),
                  (p[1] as num).toDouble(),
                ),
            ],
        ],
      );
      return m.aspect > 0 && m.widthMm > 0 && m.lenses.length == 2 ? m : null;
    } on Object {
      return null; // drawn flat instead
    }
  }

  static Map<String, FrameModel> parseAll(String source) {
    final Object? all = jsonDecode(source);
    if (all is! Map<String, dynamic>) return const <String, FrameModel>{};
    return <String, FrameModel>{
      for (final MapEntry<String, dynamic> e in all.entries)
        if (fromJson(e.value) case final FrameModel m) e.key: m,
    };
  }
}
