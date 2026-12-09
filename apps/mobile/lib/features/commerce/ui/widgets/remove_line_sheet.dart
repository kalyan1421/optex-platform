import 'package:flutter/material.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/cart.dart';
import 'product_thumbnail.dart';

/// What the customer chose to do with a line they asked to remove.
enum RemoveLineChoice { remove, moveToWishlist }

/// "Remove this from your bag?" — remove it, or keep it for later on the
/// wishlist. Resolves to null when the sheet is closed without a choice.
///
/// Built on [showOptexSheet] rather than `showChoiceSheet`, because the
/// latter resolves a dismissed sheet the same as its secondary button — and
/// here the secondary button deletes something.
Future<RemoveLineChoice?> showRemoveLineSheet(
  BuildContext context,
  CartLine line,
) => showOptexSheet<RemoveLineChoice>(
  context,
  title: 'Remove from your bag?',
  scrollable: false,
  child: Builder(
    builder: (BuildContext sheet) {
      final ThemeData theme = Theme.of(sheet);
      return Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              ProductThumbnail(imageUrl: line.product.imageUrl, size: 64),
              const SizedBox(width: AppSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      line.product.name,
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      'Not sure yet? Save it to your wishlist and find it '
                      'again any time.',
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.lg),
          Row(
            children: <Widget>[
              Expanded(
                child: OutlinedButton(
                  key: const Key('remove-line-remove'),
                  onPressed: () =>
                      Navigator.of(sheet).pop(RemoveLineChoice.remove),
                  child: const Text('Remove'),
                ),
              ),
              const SizedBox(width: AppSpacing.md),
              Expanded(
                child: FilledButton(
                  key: const Key('remove-line-wishlist'),
                  onPressed: () =>
                      Navigator.of(sheet).pop(RemoveLineChoice.moveToWishlist),
                  child: const Text('Move to wishlist'),
                ),
              ),
            ],
          ),
        ],
      );
    },
  ),
);
