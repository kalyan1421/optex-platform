import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/router/routes.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../state/try_on_providers.dart';
import '../../try_on_strings.dart';

/// "Try on" for the product page. Renders nothing for a frame that has no
/// overlay in the manifest, so the product page can place it unconditionally.
class TryOnButton extends ConsumerWidget {
  const TryOnButton({super.key, required this.slug});

  final String slug;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final bool available =
        ref.watch(tryOnManifestProvider).value?.contains(slug) ?? false;
    if (!available) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.md),
      child: OutlinedButton.icon(
        onPressed: () => context.push(Routes.tryOnOf(slug)),
        icon: const Icon(AppIcons.tryOn),
        label: const Text(TryOnStrings.tryOn),
      ),
    );
  }
}
