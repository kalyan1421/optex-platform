import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../data/frame_renderer.dart';
import '../../domain/face_fit.dart';
import '../../domain/try_on_asset.dart';
import '../../try_on_strings.dart';
import 'try_on_tools.dart';

/// Horizontal strip of frames to switch between, for the dark try-on screen.
///
/// Thumbnails are the pictures drawn on the shopper's face, so what they tap
/// is what they get. Tiles stay white —
/// the overlays are dark frames on transparency and would vanish on the dark
/// panel — and the chosen one grows a ring with a gap, so it reads at a
/// glance. The strip scrolls the chosen tile into view when it changes.
class FrameCarousel extends StatefulWidget {
  const FrameCarousel({
    super.key,
    required this.assets,
    required this.selected,
    required this.onSelected,
    this.bundled = const <String>{},
    this.fits,
  });

  final List<TryOnAsset> assets;
  final String? selected;
  final ValueChanged<String> onSelected;

  /// Slugs whose clean front view ships with the app.
  final Set<String> bundled;

  /// How each frame fits, once the face is measured. A frame that is missing
  /// has no listed size.
  final Map<String, FrameFit>? fits;

  static const double _band = 18;
  static const double tileWidth = 84;
  static const double tileHeight = 56;
  static const double _ring = 3;
  static const double _gap = 3;
  static const double _outerWidth = tileWidth + 2 * (_ring + _gap);
  static const double _outerHeight = tileHeight + 2 * (_ring + _gap);

  @override
  State<FrameCarousel> createState() => _FrameCarouselState();
}

class _FrameCarouselState extends State<FrameCarousel> {
  final ScrollController _scroll = ScrollController();

  int get _index =>
      widget.assets.indexWhere((TryOnAsset a) => a.slug == widget.selected);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => _reveal(animate: false),
    );
  }

  @override
  void didUpdateWidget(FrameCarousel old) {
    super.didUpdateWidget(old);
    if (old.selected != widget.selected) _reveal(animate: true);
  }

  /// Centres the chosen tile when it is not already comfortably in view.
  void _reveal({required bool animate}) {
    if (!mounted || !_scroll.hasClients) return;
    final int i = _index;
    if (i < 0) return;
    const double step = FrameCarousel._outerWidth + AppSpacing.sm;
    final ScrollPosition pos = _scroll.position;
    final double target =
        (AppSpacing.md +
                i * step -
                (pos.viewportDimension - FrameCarousel._outerWidth) / 2)
            .clamp(0, pos.maxScrollExtent);
    if ((target - pos.pixels).abs() < step / 2) return;
    if (animate && !MediaQuery.disableAnimationsOf(context)) {
      _scroll.animateTo(
        target,
        duration: AppMotion.medium,
        curve: AppMotion.enter,
      );
    } else {
      _scroll.jumpTo(target);
    }
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final Duration duration = MediaQuery.disableAnimationsOf(context)
        ? Duration.zero
        : AppMotion.medium;
    return SizedBox(
      height:
          FrameCarousel._outerHeight +
          (widget.fits == null ? 0 : FrameCarousel._band),
      child: ListView.separated(
        controller: _scroll,
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
        itemCount: widget.assets.length,
        separatorBuilder: (_, _) => const SizedBox(width: AppSpacing.sm),
        itemBuilder: (BuildContext context, int i) {
          final TryOnAsset asset = widget.assets[i];
          final bool isSelected = asset.slug == widget.selected;
          final FrameFit? fit = widget.fits?[asset.slug];
          final String? band = widget.fits == null
              ? null
              : fit == null
              ? TryOnStrings.sizeNotListed
              : '${TryOnStrings.fitLabel(fit.level)} ${fit.percent}%';
          return Semantics(
            button: true,
            selected: isSelected,
            label:
                'Frame ${i + 1} of ${widget.assets.length}'
                '${band == null ? '' : ', $band'}',
            child: PressScale(
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () => widget.onSelected(asset.slug),
                child: AnimatedScale(
                  scale: isSelected ? 1 : 0.9,
                  duration: duration,
                  curve: AppMotion.emphasized,
                  child: AnimatedContainer(
                    duration: duration,
                    curve: AppMotion.enter,
                    width: FrameCarousel._outerWidth,
                    padding: const EdgeInsets.all(FrameCarousel._gap),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(
                        AppRadius.lg + FrameCarousel._gap,
                      ),
                      border: Border.all(
                        color: isSelected
                            ? AppColors.lightBackground
                            : AppColors.lightBackground.withValues(alpha: 0),
                        width: FrameCarousel._ring,
                      ),
                    ),
                    child: AnimatedOpacity(
                      duration: duration,
                      opacity: isSelected ? 1 : 0.78,
                      child: Container(
                        clipBehavior: Clip.antiAlias,
                        decoration: BoxDecoration(
                          color: AppColors.lightBackground,
                          borderRadius: BorderRadius.circular(AppRadius.md),
                        ),
                        child: Column(
                          children: <Widget>[
                            if (band != null) _FitBand(text: band, fit: fit),
                            Expanded(
                              child: Padding(
                                padding: const EdgeInsets.all(
                                  AppSpacing.xs + 2,
                                ),
                                child: widget.bundled.contains(asset.slug)
                                    ? Image.asset(
                                        frontAsset(asset.slug),
                                        fit: BoxFit.contain,
                                        cacheWidth: 240,
                                      )
                                    : CachedNetworkImage(
                                        imageUrl: overlayUrl(asset),
                                        fit: BoxFit.contain,
                                        memCacheWidth: 240,
                                        errorWidget: (_, _, _) => const Icon(
                                          AppIcons.eyeglasses,
                                          color: AppColors.lightMuted,
                                        ),
                                      ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _FitBand extends StatelessWidget {
  const _FitBand({required this.text, required this.fit});

  final String text;
  final FrameFit? fit;

  @override
  Widget build(BuildContext context) => Container(
    height: FrameCarousel._band,
    width: double.infinity,
    alignment: Alignment.center,
    padding: const EdgeInsets.symmetric(horizontal: AppSpacing.xs),
    color: fit == null ? AppColors.lightMuted : fitColor(fit!.level),
    child: FittedBox(
      fit: BoxFit.scaleDown,
      child: Text(
        text,
        maxLines: 1,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
          color: AppColors.lightBackground,
          fontWeight: FontWeight.w700,
        ),
      ),
    ),
  );
}
