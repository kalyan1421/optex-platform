import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../data/frame_renderer.dart';
import '../../domain/try_on_asset.dart';

/// Horizontal strip of frames to switch between. Thumbnails are the overlays
/// themselves, so the image the shopper taps is already cached by the time
/// it is drawn on their face.
class FrameCarousel extends StatelessWidget {
  const FrameCarousel({
    super.key,
    required this.assets,
    required this.selected,
    required this.onSelected,
  });

  final List<TryOnAsset> assets;
  final String? selected;
  final ValueChanged<String> onSelected;

  static const double _tileWidth = 96;
  static const double _tileHeight = 56;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: _tileHeight,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
        itemCount: assets.length,
        separatorBuilder: (_, _) => const SizedBox(width: AppSpacing.sm),
        itemBuilder: (BuildContext context, int i) {
          final TryOnAsset asset = assets[i];
          final bool isSelected = asset.slug == selected;
          return Semantics(
            button: true,
            selected: isSelected,
            label: 'Frame ${i + 1} of ${assets.length}',
            child: InkWell(
              borderRadius: BorderRadius.circular(AppSpacing.sm),
              onTap: () => onSelected(asset.slug),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 150),
                width: _tileWidth,
                padding: const EdgeInsets.all(AppSpacing.xs),
                decoration: BoxDecoration(
                  color: AppColors.lightBackground,
                  borderRadius: BorderRadius.circular(AppSpacing.sm),
                  border: Border.all(
                    color: isSelected
                        ? AppColors.brandBlue
                        : AppColors.lightBorder,
                    width: isSelected ? 2 : 1,
                  ),
                ),
                child: CachedNetworkImage(
                  imageUrl: overlayUrl(asset),
                  fit: BoxFit.contain,
                  memCacheWidth: 240,
                  errorWidget: (_, _, _) => const Icon(
                    Icons.visibility_outlined,
                    color: AppColors.lightMuted,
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
