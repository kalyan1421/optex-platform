import '../../catalog/domain/json.dart';
import '../../catalog/domain/product.dart';

/// One frame in the compare tray.
///
/// A self-contained snapshot rather than a product id: the tray is persisted
/// on the device, and the compare screen should open instantly (and offline)
/// without refetching up to three product pages. Price and stock are therefore
/// as of when the frame was added — the product page, one tap away, is live.
///
/// The catalogue has no size or colour columns (see migrations 0030 and 0055:
/// colour is folded into the product name after an em dash, and the frame size
/// marking `52□17-140` is written into the description). Both are derived here
/// with [parseFrameSize] / [parseColour] so the table has something honest to
/// show, and "—" when the catalogue simply does not say.
class CompareItem {
  const CompareItem({
    required this.id,
    required this.slug,
    required this.name,
    required this.priceKes,
    this.brand,
    this.imageUrl,
    this.shape,
    this.material,
    this.size,
    this.colour,
    this.availableStock,
  });

  final String id;
  final String slug;
  final String name;
  final num priceKes;
  final String? brand;
  final String? imageUrl;
  final String? shape;
  final String? material;

  /// Frame measurements, e.g. `Lens 52 · Bridge 17 · Temple 140 mm`.
  final String? size;
  final String? colour;

  /// Null means unknown, never zero — see `Product.availableStock`.
  final int? availableStock;

  factory CompareItem.fromProduct(Product p) => CompareItem(
    id: p.id,
    slug: p.slug,
    name: p.name,
    priceKes: p.priceKes,
    brand: p.brand,
    imageUrl: p.primaryImageUrl,
    shape: p.frameShape,
    material: p.frameMaterial,
    size: parseFrameSize(p.description),
    colour: parseColour(p.name, p.description),
    availableStock: p.availableStock,
  );

  factory CompareItem.fromJson(Map<String, dynamic> json) => CompareItem(
    id: asString(json['id']),
    slug: asString(json['slug']),
    name: asString(json['name'], fallback: 'Untitled'),
    priceKes: asNum(json['priceKes']),
    brand: asStringOrNull(json['brand']),
    imageUrl: asStringOrNull(json['imageUrl']),
    shape: asStringOrNull(json['shape']),
    material: asStringOrNull(json['material']),
    size: asStringOrNull(json['size']),
    colour: asStringOrNull(json['colour']),
    availableStock: asIntOrNull(json['availableStock']),
  );

  Map<String, dynamic> toJson() => <String, dynamic>{
    'id': id,
    'slug': slug,
    'name': name,
    'priceKes': priceKes,
    'brand': brand,
    'imageUrl': imageUrl,
    'shape': shape,
    'material': material,
    'size': size,
    'colour': colour,
    'availableStock': availableStock,
  };

  /// Customer-facing stock wording, matching the storefront's.
  String get stockLabel {
    final int? stock = availableStock;
    if (stock == null) return 'Ask in store';
    if (stock <= 0) return 'Out of stock';
    if (stock <= Product.lowStockThreshold) return 'Only $stock left';
    return 'In stock';
  }
}

/// Reads the frame size marking (`eye□bridge-temple`) out of a description.
///
/// Matches the box glyph anywhere (`52□17-140`, `52□18`), or an ASCII spelling
/// (`52-17-140`, `52/17/140`) only right after the word "Size", so model
/// numbers elsewhere in the text are never mistaken for a size.
String? parseFrameSize(String? description) {
  if (description == null || description.isEmpty) return null;
  final RegExpMatch? m =
      RegExp(r'(\d{2})\s*[□◻▢]\s*(\d{2})(?:\s*[-–/]\s*(\d{3}))?')
          .firstMatch(description) ??
      RegExp(
        r'size\s*:?\s*(\d{2})\s*[-–/xX ]\s*(\d{2})(?:\s*[-–/ ]\s*(\d{3}))?',
        caseSensitive: false,
      ).firstMatch(description);
  if (m == null) return null;
  final String lens = m.group(1)!;
  final String bridge = m.group(2)!;
  final String? temple = m.group(3);
  return temple == null
      ? 'Lens $lens · Bridge $bridge mm'
      : 'Lens $lens · Bridge $bridge · Temple $temple mm';
}

/// The frame colour: the part of the name after an em dash
/// (`Eyeglasses — Black/Silver`), else the colour clause of a catalogue
/// description (`Rectangle frame in acetate, black/silver.`).
String? parseColour(String name, String? description) {
  final int dash = name.lastIndexOf('—');
  if (dash >= 0) {
    final String tail = name.substring(dash + 1).trim();
    if (tail.isNotEmpty) return tail;
  }
  if (description == null) return null;
  final RegExpMatch? m = RegExp(
    r'frame in [^,.]+,\s*([^.]+?)\.',
    caseSensitive: false,
  ).firstMatch(description);
  final String? colour = m?.group(1)?.trim();
  if (colour == null || colour.isEmpty) return null;
  return colour[0].toUpperCase() + colour.substring(1);
}
