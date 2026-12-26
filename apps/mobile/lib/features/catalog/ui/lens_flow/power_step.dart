import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/providers.dart' show OwnValue, customerIdProvider;
import '../../../../core/theme/app_spacing.dart';
import '../../../../core/widgets/async_views.dart';
import '../../../clinical/state/prescription_outbox.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/lens_option.dart';
import '../../state/lens_providers.dart';
import 'lens_flow_widgets.dart';

/// How the customer will give their power for prescription lenses.
enum PowerMode {
  /// Send it after ordering (`prescriptionLater`).
  later,

  /// Book an eye test; the order goes in as "send it later" and the booking
  /// screen is offered once the flow closes.
  eyeTest,

  /// A saved prescription (`prescriptionId`).
  saved,
}

/// Step 3, only for lenses that need a prescription.
///
/// Two groups: "not sure of your power" (send it later, book an eye test) and
/// "I know my power" (a saved prescription, type it in, upload a photo).
class PowerStep extends ConsumerWidget {
  const PowerStep({
    super.key,
    required this.mode,
    required this.selectedId,
    required this.onLater,
    required this.onEyeTest,
    required this.onSaved,
    required this.onTypeIn,
    required this.onUpload,
    required this.onSignIn,
  });

  final PowerMode? mode;

  /// The saved prescription currently chosen, when [mode] is saved.
  final String? selectedId;
  final VoidCallback onLater;
  final VoidCallback onEyeTest;
  final ValueChanged<SavedPrescriptionRef> onSaved;
  final VoidCallback onTypeIn;
  final VoidCallback onUpload;
  final VoidCallback onSignIn;

  static const String _later = 'later';
  static const String _eyeTest = 'eye-test';
  static String _savedKey(String id) => 'rx:$id';

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final bool signedIn = ref.watch(lensSignedInProvider);
    final AsyncValue<List<SavedPrescriptionRef>> saved = ref.watch(
      lensPrescriptionsProvider,
    );
    final List<SavedPrescriptionRef> rows =
        saved.ownValue ?? const <SavedPrescriptionRef>[];

    final bool sending = ref
        .watch(prescriptionOutboxProvider)
        .forUser(ref.watch(customerIdProvider))
        .isNotEmpty;

    final String? group = switch (mode) {
      PowerMode.later => _later,
      PowerMode.eyeTest => _eyeTest,
      PowerMode.saved when selectedId != null => _savedKey(selectedId!),
      _ => null,
    };

    void pick(String? value) {
      if (value == _later) {
        onLater();
      } else if (value == _eyeTest) {
        onEyeTest();
      } else if (value != null) {
        final SavedPrescriptionRef? rx = rows
            .where((SavedPrescriptionRef p) => _savedKey(p.id) == value)
            .firstOrNull;
        if (rx != null) onSaved(rx);
      }
    }

    return RadioGroup<String>(
      groupValue: group,
      onChanged: pick,
      child: ListView(
        padding: const EdgeInsets.all(AppSpacing.md),
        children: <Widget>[
          const StepIntro(
            title: 'Add your power',
            message:
                'Your lenses are made to your prescription. Tell us how '
                'you would like to give it.',
          ),
          const FlowGroupLabel('Not sure of your power?'),
          FadeSlideIn(
            child: _RadioCard(
              value: _later,
              icon: AppIcons.later,
              title: 'Send it after you order',
              subtitle:
                  "Order now and share your prescription later. We'll "
                  'ask for it before your lenses are made.',
              selected: group == _later,
              onTap: () => pick(_later),
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          FadeSlideIn(
            index: 1,
            child: _RadioCard(
              value: _eyeTest,
              icon: PhosphorIconsLight.calendarPlus,
              title: 'Book an eye test',
              subtitle:
                  'Order now and get tested at an Optex branch. Your '
                  'lenses are made once we have your prescription.',
              selected: group == _eyeTest,
              onTap: () => pick(_eyeTest),
            ),
          ),
          const FlowGroupLabel('I know my power'),
          if (!signedIn) ...<Widget>[
            const _Note(
              icon: AppIcons.user,
              text:
                  'Sign in to use a saved prescription, type yours in or '
                  'upload a photo of it.',
            ),
            const SizedBox(height: AppSpacing.sm),
            OutlinedButton(
              key: const ValueKey<String>('power-sign-in'),
              onPressed: onSignIn,
              child: const Text('Sign in'),
            ),
          ] else ...<Widget>[
            ...saved.when(
              skipLoadingOnRefresh: true,
              loading: () => const <Widget>[_SavedSkeleton()],
              error: (Object e, _) => <Widget>[
                _CompactError(
                  error: e,
                  onRetry: () => ref.invalidate(lensPrescriptionsProvider),
                ),
              ],
              data: (List<SavedPrescriptionRef> list) => list.isEmpty
                  ? <Widget>[if (!sending) const _NoSavedYet()]
                  : <Widget>[
                      for (int i = 0; i < list.length; i++)
                        FadeSlideIn(
                          index: i + 2,
                          child: Padding(
                            padding: const EdgeInsets.only(
                              bottom: AppSpacing.sm,
                            ),
                            child: SavedPowerCard(
                              key: ValueKey<String>('saved-${list[i].id}'),
                              prescription: list[i],
                              value: _savedKey(list[i].id),
                              selected: group == _savedKey(list[i].id),
                              onTap: () => pick(_savedKey(list[i].id)),
                            ),
                          ),
                        ),
                    ],
            ),
            if (sending)
              const _Note(
                icon: AppIcons.upload,
                text:
                    'Your photo is still being sent. It will show here once '
                    'we have it, or you can send it after you order.',
              ),
            const SizedBox(height: AppSpacing.xs),
            LensOptionCard(
              key: const ValueKey<String>('type-it-in'),
              icon: AppIcons.edit,
              title: 'Type it in',
              subtitle: 'Copy the numbers from your prescription.',
              onTap: onTypeIn,
            ),
            const SizedBox(height: AppSpacing.sm),
            LensOptionCard(
              key: const ValueKey<String>('upload-photo'),
              icon: AppIcons.upload,
              title: 'Upload a photo',
              subtitle: 'A clear photo or scan of your prescription.',
              onTap: onUpload,
            ),
          ],
        ],
      ),
    );
  }
}

/// A choice card with a radio, for the two "not sure" options.
class _RadioCard extends StatelessWidget {
  const _RadioCard({
    required this.value,
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.selected,
    required this.onTap,
  });

  final String value;
  final IconData icon;
  final String title;
  final String subtitle;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return _SelectableSurface(
      selected: selected,
      onTap: onTap,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Icon(icon, color: theme.colorScheme.primary),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  title,
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  subtitle,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
          Radio<String>(value: value),
        ],
      ),
    );
  }
}

/// A saved prescription: where it came from and when, then its numbers.
class SavedPowerCard extends StatelessWidget {
  const SavedPowerCard({
    super.key,
    required this.prescription,
    required this.value,
    required this.selected,
    required this.onTap,
  });

  final SavedPrescriptionRef prescription;

  /// This card's value in the surrounding [RadioGroup].
  final String value;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final SavedPrescriptionRef rx = prescription;
    final String? date = shortDate(rx.createdAt);
    final IconData icon = switch (rx.source) {
      PrescriptionSource.manual => AppIcons.edit,
      PrescriptionSource.consultation => AppIcons.eyeTest,
      _ => AppIcons.prescription,
    };

    return _SelectableSurface(
      selected: selected,
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(icon, color: theme.colorScheme.primary),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      rx.source.label,
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (date != null || rx.reference != null)
                      Text(
                        <String>[?date, ?rx.reference].join(' · '),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                  ],
                ),
              ),
              Radio<String>(value: value),
            ],
          ),
          if (rx.inReview) ...<Widget>[
            const SizedBox(height: AppSpacing.xs),
            const TagChip(label: 'Being checked'),
          ],
          const SizedBox(height: AppSpacing.sm),
          if (rx.hasValues)
            Padding(
              // The card's right side is slim to suit the radio button.
              padding: const EdgeInsets.only(
                right: AppSpacing.md - AppSpacing.xs,
              ),
              child: PowerTable(prescription: rx),
            )
          else
            Text(
              "We'll read the numbers from your photo.",
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
        ],
      ),
    );
  }
}

/// The bordered, tappable surface shared by the radio cards.
class _SelectableSurface extends StatelessWidget {
  const _SelectableSurface({
    required this.selected,
    required this.onTap,
    required this.child,
  });

  final bool selected;
  final VoidCallback onTap;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    return PressScale(
      child: AnimatedContainer(
        duration: MediaQuery.disableAnimationsOf(context)
            ? Duration.zero
            : AppMotion.fast,
        decoration: BoxDecoration(
          color: selected
              ? scheme.primary.withValues(alpha: 0.04)
              : scheme.surface,
          borderRadius: BorderRadius.circular(AppRadius.lg),
          border: Border.all(
            color: selected ? scheme.primary : theme.dividerColor,
            width: selected ? 1.5 : 1,
          ),
        ),
        child: Material(
          type: MaterialType.transparency,
          child: ButtonInk(
            borderRadius: BorderRadius.circular(AppRadius.lg),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.md,
                AppSpacing.md,
                AppSpacing.xs,
                AppSpacing.md,
              ),
              child: child,
            ),
          ),
        ),
      ),
    );
  }
}

class _SavedSkeleton extends StatelessWidget {
  const _SavedSkeleton();

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Loading your saved prescriptions',
    child: const Shimmer(
      child: Column(
        children: <Widget>[
          ShimmerCard(height: 132),
          SizedBox(height: AppSpacing.sm),
          ShimmerCard(height: 132),
          SizedBox(height: AppSpacing.sm),
        ],
      ),
    ),
  );
}

class _NoSavedYet extends StatelessWidget {
  const _NoSavedYet();

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.sm),
      child: Row(
        children: <Widget>[
          const EmptyIllustration(art: EmptyArt.prescriptions, size: 88),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  'No saved prescriptions yet',
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                Text(
                  'Type yours in or upload a photo, and it will be here '
                  'next time.',
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _CompactError extends StatelessWidget {
  const _CompactError({required this.error, required this.onRetry});

  final Object error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.only(bottom: AppSpacing.sm),
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(AppRadius.lg),
      border: Border.all(color: Theme.of(context).dividerColor),
    ),
    child: AppErrorView(error: error, onRetry: onRetry),
  );
}

class _Note extends StatelessWidget {
  const _Note({required this.icon, required this.text});

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: theme.colorScheme.surfaceContainerLow,
        borderRadius: BorderRadius.circular(AppRadius.md),
      ),
      child: Row(
        children: <Widget>[
          Icon(icon, color: theme.colorScheme.onSurfaceVariant),
          const SizedBox(width: AppSpacing.sm),
          Expanded(child: Text(text, style: theme.textTheme.bodySmall)),
        ],
      ),
    );
  }
}
