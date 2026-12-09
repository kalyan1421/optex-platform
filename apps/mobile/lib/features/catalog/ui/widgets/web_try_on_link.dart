import 'package:flutter/material.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../legal/legal_links.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/product.dart';

/// "Try on" link to the storefront's `/try-on?product=<slug>` page.
///
/// Deliberately minimal and self-contained: a native try-on is being built
/// separately and will replace this widget. Shown only for frames that have a
/// try-on asset (`try_on_image_url`, migration 0086).
class WebTryOnLink extends StatelessWidget {
  const WebTryOnLink({required this.product, super.key});

  final Product product;

  /// The storefront try-on URL for [slug].
  static Uri uriFor(String slug) =>
      webUri('/try-on?product=${Uri.encodeQueryComponent(slug)}');

  @override
  Widget build(BuildContext context) {
    final String? asset = product.tryOnImageUrl;
    if (asset == null || asset.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.md),
      child: Align(
        alignment: Alignment.centerLeft,
        child: OutlinedButton.icon(
          key: const ValueKey<String>('web-try-on-link'),
          onPressed: () => openWebPage(uriFor(product.slug)),
          icon: const Icon(AppIcons.tryOn),
          label: const Text('Try on'),
        ),
      ),
    );
  }
}
