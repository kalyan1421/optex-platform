import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/models/money.dart';
import '../../../../core/providers.dart' show OwnValue;
import '../../../../core/router/routes.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../domain/lens_option.dart';
import '../../state/lens_providers.dart';

/// "Choose your lenses" on the product page: lens type → coatings →
/// prescription (saved one, upload, or "I'll send it later").
///
/// Reports every change through [onChanged]; `null` means no options loaded
/// and the frame is bought as sold. Prices are display only — see
/// [LensChoice.toJson].
class LensPicker extends ConsumerStatefulWidget {
  const LensPicker({
    super.key,
    required this.choice,
    required this.onChanged,
    required this.framePriceKes,
  });

  final LensChoice? choice;
  final num framePriceKes;
  final ValueChanged<LensChoice?> onChanged;

  @override
  ConsumerState<LensPicker> createState() => _LensPickerState();
}

class _LensPickerState extends ConsumerState<LensPicker> {
  bool _seeded = false;

  void _seed(List<LensOption> options) {
    if (_seeded || widget.choice != null) return;
    _seeded = true;
    final LensOption? first = options
        .where((LensOption o) => o.isVision)
        .firstOrNull;
    if (first == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        widget.onChanged(LensChoice(vision: first, prescriptionLater: true));
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final AsyncValue<List<LensOption>> options = ref.watch(lensOptionsProvider);
    final List<LensOption> all = options.value ?? const <LensOption>[];
    final List<LensOption> visions = all
        .where((LensOption o) => o.isVision)
        .toList();
    if (visions.isEmpty) return const SizedBox.shrink();
    _seed(all);

    final ThemeData theme = Theme.of(context);
    final LensChoice? choice = widget.choice;
    final List<LensOption> coatings = all
        .where((LensOption o) => o.isCoating)
        .toList();
    final LensOption? vision = choice?.vision;

    Widget title(String text) => Padding(
      padding: const EdgeInsets.only(top: AppSpacing.md, bottom: AppSpacing.xs),
      child: Text(
        text,
        style: theme.textTheme.titleSmall?.copyWith(
          fontWeight: FontWeight.w700,
        ),
      ),
    );

    String price(num kes) => kes > 0 ? '+${formatKes(kes)}' : 'Included';

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          'Choose your lenses',
          style: theme.textTheme.titleMedium?.copyWith(
            fontWeight: FontWeight.w700,
          ),
        ),
        title('1. Lens type'),
        RadioGroup<String>(
          groupValue: vision?.id,
          onChanged: (String? id) {
            final LensOption picked = visions.firstWhere(
              (LensOption o) => o.id == id,
            );
            widget.onChanged(
              LensChoice(
                vision: picked,
                coatings: picked.isFrameOnly
                    ? const <LensOption>[]
                    : choice?.coatings ?? const <LensOption>[],
                prescriptionLater: true,
              ),
            );
          },
          child: Column(
            children: <Widget>[
              for (final LensOption o in visions)
                RadioListTile<String>(
                  value: o.id,
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  title: Text(o.name),
                  subtitle: o.description == null ? null : Text(o.description!),
                  secondary: Text(price(o.priceKes)),
                ),
            ],
          ),
        ),
        if (vision != null &&
            !vision.isFrameOnly &&
            coatings.isNotEmpty) ...<Widget>[
          title('2. Coatings (optional)'),
          for (final LensOption c in coatings)
            CheckboxListTile(
              value: choice!.coatings.any((LensOption x) => x.id == c.id),
              contentPadding: EdgeInsets.zero,
              dense: true,
              controlAffinity: ListTileControlAffinity.leading,
              title: Text(c.name),
              subtitle: c.description == null ? null : Text(c.description!),
              secondary: Text(price(c.priceKes)),
              onChanged: (bool? on) {
                final List<LensOption> next = choice.coatings
                    .where((LensOption x) => x.id != c.id)
                    .toList();
                if (on == true) next.add(c);
                widget.onChanged(choice.copyWith(coatings: next));
              },
            ),
        ],
        if (vision != null && vision.requiresPrescription)
          _PrescriptionStep(
            choice: choice!,
            onChanged: widget.onChanged,
            title: title,
          ),
        if (vision != null) ...<Widget>[
          const SizedBox(height: AppSpacing.sm),
          Text(
            'Frame ${formatKes(widget.framePriceKes)} + lenses '
            '${choice!.lensPriceKes > 0 ? formatKes(choice.lensPriceKes) : 'included'} = '
            '${formatKes(widget.framePriceKes + choice.lensPriceKes)}',
            style: theme.textTheme.bodyMedium?.copyWith(
              fontWeight: FontWeight.w600,
              color: theme.colorScheme.primary,
            ),
          ),
        ],
      ],
    );
  }
}

class _PrescriptionStep extends ConsumerWidget {
  const _PrescriptionStep({
    required this.choice,
    required this.onChanged,
    required this.title,
  });

  final LensChoice choice;
  final ValueChanged<LensChoice?> onChanged;
  final Widget Function(String) title;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final List<SavedPrescriptionRef> saved =
        ref.watch(lensPrescriptionsProvider).ownValue ??
        const <SavedPrescriptionRef>[];
    final String mode = choice.prescriptionId != null ? 'saved' : 'later';

    String label(SavedPrescriptionRef p) {
      final DateTime? d = p.createdAt?.toLocal();
      return d == null
          ? 'Saved prescription'
          : 'Uploaded ${d.day}/${d.month}/${d.year}';
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        title('Your prescription'),
        RadioGroup<String>(
          groupValue: mode,
          onChanged: (String? v) {
            if (v == 'saved' && saved.isNotEmpty) {
              onChanged(
                choice.copyWith(
                  prescriptionId: saved.first.id,
                  prescriptionLater: false,
                ),
              );
            } else {
              onChanged(
                choice.copyWith(
                  clearPrescription: true,
                  prescriptionLater: true,
                ),
              );
            }
          },
          child: Column(
            children: <Widget>[
              if (saved.isNotEmpty)
                RadioListTile<String>(
                  value: 'saved',
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  title: const Text('Use a saved prescription'),
                  subtitle: mode == 'saved'
                      ? DropdownButton<String>(
                          isExpanded: true,
                          value: choice.prescriptionId,
                          items: <DropdownMenuItem<String>>[
                            for (final SavedPrescriptionRef p in saved)
                              DropdownMenuItem<String>(
                                value: p.id,
                                child: Text(label(p)),
                              ),
                          ],
                          onChanged: (String? id) => onChanged(
                            choice.copyWith(
                              prescriptionId: id,
                              prescriptionLater: false,
                            ),
                          ),
                        )
                      : null,
                ),
              const RadioListTile<String>(
                value: 'later',
                contentPadding: EdgeInsets.zero,
                dense: true,
                title: Text("I'll send it later"),
                subtitle: Text(
                  "We'll contact you for it before your lenses are made.",
                ),
              ),
            ],
          ),
        ),
        TextButton.icon(
          onPressed: () async {
            await context.push(Routes.prescriptionUpload);
            ref.invalidate(lensPrescriptionsProvider);
          },
          icon: const Icon(Icons.upload_file_outlined),
          label: const Text('Upload a prescription now'),
        ),
      ],
    );
  }
}
