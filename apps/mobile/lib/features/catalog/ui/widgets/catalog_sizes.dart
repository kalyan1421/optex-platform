import '../../../../core/theme/app_spacing.dart';

/// Named measurements for the catalog's own components.
///
/// Spacing still comes from `AppSpacing` and corners from `AppRadius`; these
/// are the few sizes that belong to one component (a card's text block, a
/// rail's card width) and would otherwise appear as bare numbers.
class CatalogSizes {
  const CatalogSizes._();

  /// Padding inside the small white discs on a card photo (heart, compare):
  /// a 30-point disc around an 18-point glyph.
  static const double disc = 6;

  /// Glyph size on those discs and on small pills.
  static const double discIcon = 18;

  /// Height of a grid card's block under its square photo, in two parts: the
  /// text lines (tag row, brand, two lines of name, the price), which grow
  /// with the customer's text size, and the padding and gaps, which do not.
  /// Added up by `textBoxHeight` at the call site.
  static const double gridCardText = 92;
  static const double gridCardGaps = 24;

  /// Width of a card in a horizontal rail: two and a bit fit a phone, which
  /// says "there is more this way".
  static const double railCardWidth = 164;

  /// "Shop by need" tile photo, square.
  static const double needTile = 132;

  /// Product page gallery height.
  static const double gallery = 340;

  /// Home hero/promotion carousel height.
  static const double hero = 200;

  /// The full-width home banner: height as a share of the screen width,
  /// held between a floor (small phones keep room for the copy) and a
  /// ceiling (tablets do not get a wall of banner).
  static const double heroAspect = 0.92;
  static const double heroMin = 320;
  static const double heroMax = 440;

  /// The rounded promo strip under the banner.
  static const double promoStrip = 104;
  static const double promoViewport = 0.84;

  /// Home photo tiles: four to a row, square, with a label under each.
  static const int tilesPerRow = 4;
  static const double shapeTileHeight = 132;
  static const double campaignCard = 196;

  /// Width of the left facet rail on the filter page.
  static const double facetRail = 128;

  /// Width of the accent bar marking the active facet.
  static const double facetAccent = 3;

  /// Pager dot: resting diameter, and the width of the active pill.
  static const double dot = 6;
  static const double dotActive = 18;

  /// Avatar circle in the home header.
  static const double avatar = 40;

  /// The sticky search pill.
  static const double searchPill = 48;

  /// Testimonial card width in its rail.
  static const double testimonialWidth = 280;

  /// Histogram bar thickness on the product page.
  static const double histogramBar = 6;

  /// Width of the star label column beside each histogram bar.
  static const double histogramLabel = 28;

  /// Key column of the product details table.
  static const double detailKey = 120;

  /// Shape facet card: the drawn silhouette's box.
  static const double shapeGlyphWidth = 64;
  static const double shapeGlyphHeight = 28;

  /// List-view card photo, width over height.
  static const double listPhotoAspect = 16 / 10;

  /// Distance from the end of a list at which the next page starts loading:
  /// roughly two rows, about one request's time on 3G.
  static const double loadMoreThreshold = 600;

  /// Space reserved under a rail card's photo; see [gridCardText].
  static const double railHeightExtra = AppSpacing.xs;
}
