import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../../core/widgets/async_views.dart';
import '../../../catalog/domain/lens_option.dart';
import '../../../catalog/state/lens_providers.dart';
import '../../../catalog/ui/widgets/lens_picker.dart';
import '../../../ui_kit/surfaces.dart';
import '../../domain/cart.dart';
import '../../domain/lens_summary.dart';
import '../../state/cart_providers.dart';

/// The lens choice a cart line already carries, rebuilt from the live option
/// list so the picker opens on it. Options that have since been switched off
/// are dropped (a retired lens type gives null, and the picker falls back to
/// its own default). Null when the line has no lenses.
LensChoice? lensChoiceFromSummary(LensSummary? lens, List<LensOption> options) {
  if (lens == null || lens.visionId == null) return null;
  final LensOption? vision = options
      .where((LensOption o) => o.isVision && o.id == lens.visionId)
      .firstOrNull;
  if (vision == null) return null;
  return LensChoice(
    vision: vision,
    coatings: <LensOption>[
      for (final LensOption o in options)
        if (o.isCoating && lens.coatingIds.contains(o.id)) o,
    ],
    prescriptionId: lens.prescriptionId,
    prescriptionLater: lens.prescriptionId == null,
  );
}

/// Opens the lens picker for [line] and saves the new choice through
/// `PATCH /cart/items/:id/lens`. Resolves to a message for a snackbar, or
/// null when the customer closed the sheet without saving.
Future<String?> showChangeLensesSheet(BuildContext context, CartLine line) =>
    showModalBottomSheet<String>(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (BuildContext context) => ChangeLensesSheet(line: line),
    );

class ChangeLensesSheet extends ConsumerStatefulWidget {
  const ChangeLensesSheet({super.key, required this.line});

  final CartLine line;

  @override
  ConsumerState<ChangeLensesSheet> createState() => _ChangeLensesSheetState();
}

class _ChangeLensesSheetState extends ConsumerState<ChangeLensesSheet> {
  LensChoice? _choice;
  bool _seeded = false;
  bool _saving = false;
  String? _error;

  Future<void> _save() async {
    final LensChoice? choice = _choice;
    if (choice == null || !choice.isComplete) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    final CartActionResult result = await ref
        .read(cartControllerProvider.notifier)
        .updateLens(widget.line.id, choice.toJson());
    if (!mounted) return;
    if (result.succeeded) {
      Navigator.of(context).pop('Lenses updated.');
    } else {
      // Keep the sheet open so the customer can pick again.
      setState(() {
        _saving = false;
        _error = result.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final AsyncValue<List<LensOption>> options = ref.watch(lensOptionsProvider);

    return Padding(
      padding: EdgeInsets.fromLTRB(
        AppSpacing.md,
        0,
        AppSpacing.md,
        AppSpacing.md + sheetBottomInset(context),
      ),
      child: options.when(
        loading: () => const SizedBox(
          height: 200,
          child: AppLoading(label: 'Loading lens options…'),
        ),
        error: (Object error, StackTrace stack) => AppErrorView(
          error: error,
          onRetry: () => ref.invalidate(lensOptionsProvider),
        ),
        data: (List<LensOption> all) {
          if (!_seeded) {
            _seeded = true;
            _choice = lensChoiceFromSummary(widget.line.lens, all);
          }
          return SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Text(
                  'Change lenses — ${widget.line.product.name}',
                  style: theme.textTheme.titleMedium,
                ),
                const SizedBox(height: AppSpacing.md),
                LensPicker(
                  choice: _choice,
                  framePriceKes: widget.line.product.listPriceKes ?? 0,
                  onChanged: (LensChoice? next) =>
                      setState(() => _choice = next),
                ),
                if (_error != null) ...<Widget>[
                  const SizedBox(height: AppSpacing.sm),
                  Text(
                    _error!,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.error,
                    ),
                  ),
                ],
                const SizedBox(height: AppSpacing.md),
                FilledButton(
                  key: const Key('change-lenses-save'),
                  onPressed:
                      (_saving || _choice == null || !_choice!.isComplete)
                      ? null
                      : _save,
                  child: Text(_saving ? 'Saving…' : 'Save lenses'),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}
