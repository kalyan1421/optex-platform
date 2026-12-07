import 'dart:convert';

/// How an overlay image is drawn.
///
/// `cutout` is a transparent PNG/WebP of the frame front. `multiply` is the
/// storefront's fallback for a frame whose cutout was not good enough: the
/// white-background product photo, cropped to [TryOnCrop] and drawn with a
/// multiply blend so the white disappears.
enum TryOnMode { cutout, multiply }

/// The part of the source image that holds the frame, as fractions of the
/// image's width and height. Only used in [TryOnMode.multiply].
class TryOnCrop {
  const TryOnCrop({
    required this.x,
    required this.y,
    required this.w,
    required this.h,
  });

  static const TryOnCrop full = TryOnCrop(x: 0, y: 0, w: 1, h: 1);

  final double x;
  final double y;
  final double w;
  final double h;

  static TryOnCrop? fromJson(Object? raw) {
    if (raw is! Map<String, dynamic>) return null;
    final double? x = _num(raw['x']);
    final double? y = _num(raw['y']);
    final double? w = _num(raw['w']);
    final double? h = _num(raw['h']);
    if (x == null || y == null || w == null || h == null) return null;
    if (w <= 0 || h <= 0) return null;
    return TryOnCrop(x: x, y: y, w: w, h: h);
  }
}

/// One frame's try-on overlay and the geometry needed to place it.
///
/// Mirrors an entry of `apps/web/lib/tryon-manifest.json` (bundled here as
/// `assets/tryon/tryon-manifest.json`, see the README next to it).
class TryOnAsset {
  const TryOnAsset({
    required this.slug,
    required this.mode,
    required this.src,
    required this.width,
    required this.height,
    required this.eyeLine,
    this.crop = TryOnCrop.full,
  });

  /// Product slug; the manifest key.
  final String slug;
  final TryOnMode mode;

  /// Storefront-relative path, e.g. `/products/<slug>/tryon.webp`. Resolve it
  /// with `AppEnv.mediaUrl`.
  final String src;

  /// Pixel size of the overlay; only the aspect ratio matters for placement.
  final int width;
  final int height;

  /// Fraction of the overlay's height at which the pupils sit.
  final double eyeLine;
  final TryOnCrop crop;

  /// Height over width of the drawn overlay.
  double get aspect => height / width;

  /// Parses one manifest entry, or returns null when it cannot be placed.
  static TryOnAsset? fromJson(String slug, Object? raw) {
    if (slug.isEmpty || raw is! Map<String, dynamic>) return null;
    final Object? src = raw['src'];
    final double? width = _num(raw['width']);
    final double? height = _num(raw['height']);
    final double? eyeLine = _num(raw['eyeLine']);
    if (src is! String || src.trim().isEmpty) return null;
    if (width == null || height == null || width <= 0 || height <= 0) {
      return null;
    }
    if (eyeLine == null || eyeLine < 0 || eyeLine > 1) return null;
    final TryOnMode? mode = switch (raw['mode']) {
      null || 'cutout' => TryOnMode.cutout,
      'multiply' => TryOnMode.multiply,
      _ => null,
    };
    if (mode == null) return null;
    final TryOnCrop crop = TryOnCrop.fromJson(raw['crop']) ?? TryOnCrop.full;
    return TryOnAsset(
      slug: slug,
      mode: mode,
      src: src.trim(),
      width: width.round(),
      height: height.round(),
      eyeLine: eyeLine,
      crop: crop,
    );
  }
}

/// Every frame that can be tried on, in manifest order.
class TryOnManifest {
  const TryOnManifest(this.assets);

  static const TryOnManifest empty = TryOnManifest(<String, TryOnAsset>{});

  /// Keyed by product slug. Insertion order is the manifest's order, which is
  /// the order the carousel shows.
  final Map<String, TryOnAsset> assets;

  bool get isEmpty => assets.isEmpty;
  List<String> get slugs => assets.keys.toList(growable: false);
  TryOnAsset? operator [](String? slug) => slug == null ? null : assets[slug];
  bool contains(String? slug) => slug != null && assets.containsKey(slug);

  /// Parses the manifest JSON. Entries that cannot be placed are skipped
  /// rather than failing the whole manifest, so one bad row never takes
  /// try-on away from every frame.
  static TryOnManifest parse(String source) {
    final Object? decoded;
    try {
      decoded = jsonDecode(source);
    } on FormatException {
      return empty;
    }
    if (decoded is! Map<String, dynamic>) return empty;
    final Map<String, TryOnAsset> assets = <String, TryOnAsset>{};
    decoded.forEach((String slug, Object? raw) {
      final TryOnAsset? asset = TryOnAsset.fromJson(slug, raw);
      if (asset != null) assets[slug] = asset;
    });
    return TryOnManifest(assets);
  }
}

double? _num(Object? v) => switch (v) {
  final num n when n.isFinite => n.toDouble(),
  _ => null,
};
