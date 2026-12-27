import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_strings.dart';

/// A product photograph, or an honest stand-in for one.
///
/// Three states, because a catalogue image can fail in three ways: there is
/// no URL at all (an unuploaded seed row), the URL is still downloading, or
/// the download failed. None of them may render as a broken-image glyph or an
/// unbounded blank, so each gets a deliberate placeholder.
///
/// `BoxFit.contain` rather than `cover`: these are frames photographed on
/// white, and cropping a pair of glasses to fill a square is how you lose the
/// temples. A contained picture stands on [productTile] with no white box
/// around it; a `cover` picture (an uploaded banner) is shown as it is.
class ProductImage extends StatelessWidget {
  const ProductImage({
    super.key,
    required this.url,
    this.fit = BoxFit.contain,
    this.padding = AppSpacing.sm,
    this.showLabelOnError = false,
  });

  final String? url;
  final BoxFit fit;
  final double padding;

  /// Whether the failure state spells out why it is empty. On a small grid
  /// tile the icon alone is clearer; on a full-bleed gallery it is not.
  final bool showLabelOnError;

  @override
  Widget build(BuildContext context) {
    final String? source = url;
    if (source == null || source.isEmpty) {
      return _Fallback(
        showLabel: showLabelOnError,
        icon: PhosphorIconsLight.eyeglasses,
      );
    }

    // Decode at the size it is drawn, not the size it was uploaded. A 2000px
    // catalogue photo decoded whole for a 170dp grid tile costs ~16 MB of
    // image cache per tile; at display size it is a few hundred KB, which is
    // the difference between a smooth grid and a janky one on a budget phone.
    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints constraints) =>
          _network(context, source, constraints),
    );
  }

  Widget _network(
    BuildContext context,
    String source,
    BoxConstraints constraints,
  ) {
    final int? cacheWidth = decodeWidthFor(
      constraints.maxWidth,
      MediaQuery.devicePixelRatioOf(context),
    );
    if (fit == BoxFit.contain) {
      return ProductPicture(
        url: source,
        padding: padding,
        cacheWidth: cacheWidth,
        placeholder: const _Skeleton(),
        error: _Fallback(
          showLabel: showLabelOnError,
          icon: PhosphorIconsLight.imageBroken,
        ),
      );
    }
    return CachedNetworkImage(
      imageUrl: source,
      fit: fit,
      // Width only, so the decoder keeps the photo's own aspect ratio.
      memCacheWidth: cacheWidth,
      // Keeps the crossfade from flashing white over the placeholder.
      fadeInDuration: const Duration(milliseconds: 180),
      fadeOutDuration: const Duration(milliseconds: 120),
      imageBuilder: (BuildContext context, ImageProvider<Object> image) =>
          Padding(
            padding: EdgeInsets.all(padding),
            child: Image(image: image, fit: fit),
          ),
      placeholder: (BuildContext context, String _) => const _Skeleton(),
      errorWidget: (BuildContext context, String url, Object error) =>
          _Fallback(
            showLabel: showLabelOnError,
            icon: PhosphorIconsLight.imageBroken,
          ),
    );
  }
}

/// The colour a product stands on. In dark mode it is a mid slate, not the
/// page's near-black: half the catalogue is black frames.
Color productTile(Brightness brightness) => brightness == Brightness.dark
    ? Color.lerp(AppColors.darkSurface, AppColors.darkMuted, 0.55)!
    : AppColors.lightSurface;

final RegExp _shopPhoto = RegExp(r'/products/([a-z0-9-]+)/(front|angle)\.webp');
final RegExp _seedPhoto = RegExp(r'/seed/([a-z0-9_]+)\.png');

/// The bundled cut-out of one of the shop's own photos, or null for any other
/// picture. Made by `tool/make_product_cutouts.py`.
String? productCutoutAsset(String url) {
  final RegExpMatch? shop = _shopPhoto.firstMatch(url);
  if (shop != null) {
    return 'assets/branding/cut_${shop.group(1)}_${shop.group(2)}.webp';
  }
  final RegExpMatch? seed = _seedPhoto.firstMatch(url);
  return seed == null ? null : 'assets/branding/cut_seed_${seed.group(1)}.webp';
}

/// A product with its background gone, on [productTile].
///
/// The shop's own photos have a bundled cut-out. Any other picture (one added
/// in admin) is multiplied into the tile, which turns its white backdrop into
/// the tile's colour.
class ProductPicture extends StatelessWidget {
  const ProductPicture({
    super.key,
    required this.url,
    required this.placeholder,
    required this.error,
    this.padding = 0,
    this.cacheWidth,
  });

  final String url;
  final Widget placeholder;
  final Widget error;
  final double padding;
  final int? cacheWidth;

  @override
  Widget build(BuildContext context) {
    final Color tile = productTile(Theme.of(context).brightness);
    final String? cutout = productCutoutAsset(url);
    return ColoredBox(
      color: tile,
      child: SizedBox.expand(
        child: cutout == null
            ? _photo(tile)
            : Padding(
                padding: EdgeInsets.all(padding),
                child: Image.asset(
                  cutout,
                  fit: BoxFit.contain,
                  cacheWidth: cacheWidth,
                  excludeFromSemantics: true,
                  // A frame added to the shop after this version of the app.
                  errorBuilder: (_, _, _) => _photo(tile),
                ),
              ),
      ),
    );
  }

  Widget _photo(Color tile) => CachedNetworkImage(
    imageUrl: url,
    memCacheWidth: cacheWidth,
    fadeInDuration: const Duration(milliseconds: 180),
    fadeOutDuration: const Duration(milliseconds: 120),
    imageBuilder: (BuildContext context, ImageProvider<Object> image) =>
        Padding(
          padding: EdgeInsets.all(padding),
          child: Image(
            image: image,
            fit: BoxFit.contain,
            color: tile,
            colorBlendMode: BlendMode.multiply,
          ),
        ),
    placeholder: (BuildContext context, String _) => placeholder,
    errorWidget: (BuildContext context, String _, Object _) => error,
  );
}

/// Pixel width to decode an image at, for a box [logicalWidth] wide.
///
/// Null (decode at full size) when the box is unbounded. Rounded up to a
/// multiple of 64 so near-identical tile sizes share one cache entry.
int? decodeWidthFor(double logicalWidth, double devicePixelRatio) {
  if (!logicalWidth.isFinite || logicalWidth <= 0) return null;
  final int px = (logicalWidth * devicePixelRatio).ceil();
  return ((px + 63) ~/ 64) * 64;
}

/// While the photo downloads: the shimmer every other first load uses, not
/// a spinner per tile.
class _Skeleton extends StatelessWidget {
  const _Skeleton();

  @override
  Widget build(BuildContext context) =>
      const Shimmer(child: ShimmerBox(radius: 0));
}

class _Fallback extends StatelessWidget {
  const _Fallback({required this.showLabel, required this.icon});

  final bool showLabel;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final bool isDark = theme.brightness == Brightness.dark;
    return ColoredBox(
      color: isDark ? AppColors.darkSurface : AppColors.lightSurface,
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Icon(icon, size: AppSpacing.xl, color: theme.colorScheme.outline),
            if (showLabel) ...<Widget>[
              const SizedBox(height: AppSpacing.sm),
              Text(
                CatalogStrings.imageUnavailable,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.outline,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
