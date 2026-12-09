import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';

import '../../../ui_kit/ui_kit.dart';
import 'product_image.dart';

/// A frame's try-on cut-out (transparent background), floated on a coloured
/// banner or tile.
///
/// Unlike [ProductImage] it draws nothing while loading and nothing on
/// failure: a grey placeholder box on a campaign banner looks broken, while a
/// banner without its frame still reads as a banner.
class FrameCutout extends StatelessWidget {
  const FrameCutout({super.key, required this.url, this.angle = 0});

  final String url;

  /// Tilt in radians, for a stacked, hand-placed look.
  final double angle;

  @override
  Widget build(BuildContext context) {
    final bool still = MediaQuery.disableAnimationsOf(context);
    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints constraints) {
        final Widget image = CachedNetworkImage(
          imageUrl: url,
          fit: BoxFit.contain,
          memCacheWidth: decodeWidthFor(
            constraints.maxWidth,
            MediaQuery.devicePixelRatioOf(context),
          ),
          fadeInDuration: still ? Duration.zero : AppMotion.medium,
          placeholder: (BuildContext context, String _) =>
              const SizedBox.shrink(),
          errorWidget: (BuildContext context, String _, Object _) =>
              const SizedBox.shrink(),
        );
        return Transform.rotate(angle: angle, child: image);
      },
    );
  }
}
