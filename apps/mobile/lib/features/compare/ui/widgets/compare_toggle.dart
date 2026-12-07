import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/router/routes.dart';
import '../../../catalog/domain/product.dart';
import '../../state/compare_providers.dart';

/// Adds a frame to (or takes it out of) the compare tray.
///
/// Two looks: [compact] is a small disc for overlaying a product card's photo,
/// next to the wishlist heart; the full size is an app-bar action on the
/// product page. Both confirm with a snackbar whose action opens the table, so
/// there is always a way to get to it from where the customer is.
class CompareToggle extends ConsumerWidget {
  const CompareToggle({super.key, required this.product, this.compact = false});

  final Product product;
  final bool compact;

  void _onTap(BuildContext context, WidgetRef ref) {
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    final CompareToggleResult result = ref
        .read(compareProvider.notifier)
        .toggle(product);
    final int count = ref.read(compareProvider).length;

    final String message = switch (result) {
      CompareToggleResult.added => 'Added to compare ($count of $kMaxCompare)',
      CompareToggleResult.removed => 'Removed from compare',
      CompareToggleResult.full =>
        'You can compare up to $kMaxCompare frames. Remove one first.',
    };

    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(message),
          duration: const Duration(seconds: 3),
          action: count > 0
              ? SnackBarAction(
                  label: 'Compare',
                  onPressed: () => context.push(Routes.compare),
                )
              : null,
        ),
      );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final bool selected = ref.watch(
      compareIdsProvider.select((Set<String> ids) => ids.contains(product.id)),
    );
    final String tooltip = selected ? 'Remove from compare' : 'Add to compare';
    final Icon icon = Icon(
      selected ? Icons.compare_rounded : Icons.compare_outlined,
      color: selected ? theme.colorScheme.primary : theme.colorScheme.onSurface,
      size: compact ? 18 : 24,
    );

    if (!compact) {
      return IconButton(
        onPressed: () => _onTap(context, ref),
        icon: icon,
        tooltip: tooltip,
        isSelected: selected,
      );
    }

    return Semantics(
      button: true,
      selected: selected,
      label: tooltip,
      child: Material(
        color: selected
            ? theme.colorScheme.primaryContainer
            : theme.colorScheme.surface.withValues(alpha: 0.92),
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: () => _onTap(context, ref),
          child: Padding(padding: const EdgeInsets.all(6), child: icon),
        ),
      ),
    );
  }
}

/// An app-bar shortcut to the compare table, badged with the tray count.
/// Renders nothing while the tray is empty.
class CompareTrayButton extends ConsumerWidget {
  const CompareTrayButton({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final int count = ref.watch(compareProvider.select((l) => l.length));
    if (count == 0) return const SizedBox.shrink();
    return IconButton(
      tooltip: 'Compare $count frames',
      onPressed: () => context.push(Routes.compare),
      icon: Badge.count(count: count, child: const Icon(Icons.compare_rounded)),
    );
  }
}
