import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/providers.dart' show OwnValue;
import '../../../../core/theme/app_spacing.dart';
import '../../../account/state/branch_providers.dart';
import '../../../clinical/domain/nairobi_time.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/checkout_draft.dart';
import '../../domain/delivery_options.dart';
import '../../state/checkout_providers.dart';
import 'checkout_banner.dart';
import 'pickup_pickers.dart';
import 'selectable_card.dart';

/// How the current delivery choice reads in one line, for the bag's sticky
/// bar: "Deliver to · Home, Ngong Rd" or "Collect at · Optex Westlands".
typedef DeliveryChoiceSummary = ({
  IconData icon,
  String label,
  String value,
  SavedAddress? address,
});

/// The saved address delivery will go to: the one picked, else (unless a new
/// address was asked for) the default or last-used one.
SavedAddress? chosenSavedAddress(
  CheckoutState checkout,
  List<SavedAddress> saved, {
  String? lastUsedId,
}) {
  if (checkout.newAddress) return null;
  final String? picked = checkout.savedAddressId;
  if (picked != null) {
    for (final SavedAddress a in saved) {
      if (a.id == picked) return a;
    }
  }
  return preferredSavedAddress(saved, lastUsedId: lastUsedId);
}

DeliveryChoiceSummary deliveryChoiceSummary({
  required CheckoutState checkout,
  required List<SavedAddress> saved,
  required DeliveryOptions options,
  String? lastUsedId,
}) {
  switch (checkout.delivery) {
    case DeliveryOption.delivery:
      final SavedAddress? a = chosenSavedAddress(
        checkout,
        saved,
        lastUsedId: lastUsedId,
      );
      return (
        icon: AppIcons.delivery,
        label: 'Deliver to',
        value: a == null
            ? 'your address'
            : <String>[
                a.title,
                a.shipping.address,
              ].where((String s) => s.trim().isNotEmpty).join(' · '),
        address: a,
      );
    case DeliveryOption.pickup:
      final PickupBranch? b = checkout.branch;
      return (
        icon: AppIcons.branches,
        label: 'Collect at',
        value: b == null ? 'Choose a branch' : 'Optex ${b.name}',
        address: null,
      );
    case DeliveryOption.station:
      final PickupStation? s = options.station(checkout.stationId);
      return (
        icon: PhosphorIconsLight.package,
        label: 'Collect at',
        value: s == null ? 'Choose a pickup station' : s.label,
        address: null,
      );
  }
}

/// The two (or three) big ways to get an order: delivered, collected from a
/// branch, or collected from a courier pickup station when any exist.
class DeliveryModeCards extends StatelessWidget {
  const DeliveryModeCards({
    super.key,
    required this.selected,
    required this.onSelected,
    this.pickupInStore = true,
    this.stationsOffered = false,
    this.enabled = true,
  });

  final DeliveryOption selected;
  final ValueChanged<DeliveryOption> onSelected;
  final bool pickupInStore;
  final bool stationsOffered;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    final List<(DeliveryOption, IconData, String, String, String?)> modes =
        <(DeliveryOption, IconData, String, String, String?)>[
          (
            DeliveryOption.delivery,
            AppIcons.delivery,
            'Deliver to me',
            'To your home or office',
            null,
          ),
          if (pickupInStore)
            (
              DeliveryOption.pickup,
              AppIcons.branches,
              'Collect from a branch',
              'Pick it up at an Optex branch near you',
              'Free',
            ),
          if (stationsOffered)
            (
              DeliveryOption.station,
              PhosphorIconsLight.package,
              'Courier pickup station',
              'Collect from a pickup point in your town',
              null,
            ),
        ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        for (final (
              DeliveryOption option,
              IconData icon,
              String title,
              String subtitle,
              String? tag,
            )
            in modes) ...<Widget>[
          SelectableCard(
            key: Key('delivery-mode-${option.wire}'),
            icon: icon,
            title: title,
            subtitle: subtitle,
            selected: option == selected,
            trailing: tag == null
                ? null
                : TagChip(
                    label: tag,
                    color: Theme.of(context).colorScheme.primary,
                  ),
            onTap: enabled ? () => onSelected(option) : null,
          ),
          const SizedBox(height: AppSpacing.sm),
        ],
      ],
    );
  }
}

/// A saved address as a selectable card.
class SavedAddressCard extends StatelessWidget {
  const SavedAddressCard({
    super.key,
    required this.address,
    required this.selected,
    required this.onTap,
  });

  final SavedAddress address;
  final bool selected;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final ShippingAddress s = address.shipping;
    return SelectableCard(
      key: Key('saved-address-${address.id}'),
      icon: AppIcons.pin,
      title: address.title,
      subtitle: <String>[
        s.oneLine,
        <String>[s.name, s.phone].where((String v) => v.isNotEmpty).join(' · '),
      ].where((String v) => v.isNotEmpty).join('\n'),
      selected: selected,
      trailing: address.isDefault ? const TagChip(label: 'Default') : null,
      onTap: onTap,
    );
  }
}

/// A dashed-feeling "add" row: an outlined card with a plus.
class AddChoiceCard extends StatelessWidget {
  const AddChoiceCard({
    super.key,
    required this.label,
    required this.onTap,
    this.icon = AppIcons.plus,
    this.selected = false,
  });

  final String label;
  final IconData icon;
  final VoidCallback? onTap;
  final bool selected;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    return PressScale(
      child: Material(
        color: selected
            ? scheme.primary.withValues(alpha: 0.05)
            : scheme.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.lg),
          side: BorderSide(
            color: selected ? scheme.primary : theme.dividerColor,
            width: selected ? 1.5 : 1,
          ),
        ),
        clipBehavior: Clip.antiAlias,
        child: ButtonInk(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child: Row(
              children: <Widget>[
                Icon(icon, color: scheme.primary),
                const SizedBox(width: AppSpacing.md),
                Expanded(
                  child: Text(
                    label,
                    style: theme.textTheme.titleSmall?.copyWith(
                      color: scheme.primary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                if (selected)
                  Icon(PhosphorIconsFill.checkCircle, color: scheme.primary),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// The chosen branch, with today's hours and a way to change it — or a
/// prompt to choose one.
class ChosenBranchCard extends ConsumerWidget {
  const ChosenBranchCard({
    super.key,
    required this.branch,
    required this.onChoose,
    this.enabled = true,
  });

  final PickupBranch? branch;
  final VoidCallback onChoose;
  final bool enabled;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final PickupBranch? b = branch;
    if (b == null) {
      return AddChoiceCard(
        key: const Key('choose-branch'),
        label: 'Choose a branch',
        icon: AppIcons.branches,
        onTap: enabled ? onChoose : null,
      );
    }
    final ThemeData theme = Theme.of(context);
    // Branch hours are Nairobi hours, whatever the phone's zone.
    final DateTime now = nairobiWallClock();
    final String? closure = ref
        .watch(branchClosureProvider((branchId: b.id, date: dateKeyOf(now))))
        .value;
    final String? today = b.todayLabel(now, closure: closure);
    return OutlineCard(
      key: const Key('chosen-branch'),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Icon(AppIcons.branches, color: theme.colorScheme.primary),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  'Optex ${b.name}',
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                if (b.where != null)
                  Text(
                    b.where!,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                if (today != null) ...<Widget>[
                  const SizedBox(height: AppSpacing.xs),
                  BranchHoursLine(label: today),
                ],
              ],
            ),
          ),
          if (enabled)
            TextButton(onPressed: onChoose, child: const Text('Change')),
        ],
      ),
    );
  }
}

/// The chosen pickup station, or a prompt to choose one.
class ChosenStationCard extends StatelessWidget {
  const ChosenStationCard({
    super.key,
    required this.station,
    required this.onChoose,
    this.enabled = true,
  });

  final PickupStation? station;
  final VoidCallback onChoose;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    final PickupStation? s = station;
    if (s == null) {
      return AddChoiceCard(
        key: const Key('choose-station'),
        label: 'Choose a pickup station',
        icon: PhosphorIconsLight.package,
        onTap: enabled ? onChoose : null,
      );
    }
    final ThemeData theme = Theme.of(context);
    return OutlineCard(
      key: const Key('chosen-station'),
      child: Row(
        children: <Widget>[
          Icon(PhosphorIconsLight.package, color: theme.colorScheme.primary),
          const SizedBox(width: AppSpacing.md),
          Expanded(child: Text(s.label, style: theme.textTheme.bodyMedium)),
          if (enabled)
            TextButton(onPressed: onChoose, child: const Text('Change')),
        ],
      ),
    );
  }
}

/// The bag's "how would you like it?" sheet: the delivery modes, then the
/// saved addresses, the branch or the station for the one chosen. Every tap
/// goes straight into checkout state, so checkout opens on the same choice.
Future<void> showDeliveryChoiceSheet(BuildContext context) =>
    showOptexSheet<void>(
      context,
      title: 'How would you like it?',
      child: const DeliveryChoiceBody(),
    );

class DeliveryChoiceBody extends ConsumerWidget {
  const DeliveryChoiceBody({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final CheckoutState checkout = ref.watch(checkoutControllerProvider);
    final CheckoutController controller = ref.read(
      checkoutControllerProvider.notifier,
    );
    final DeliveryOptions options =
        ref.watch(deliveryOptionsProvider).value ?? DeliveryOptions.none;
    final AsyncValue<List<SavedAddress>> savedAsync = ref.watch(
      savedAddressesProvider,
    );
    final List<SavedAddress> saved =
        savedAsync.ownValue ?? const <SavedAddress>[];
    final String? lastUsed = ref.watch(lastUsedAddressIdProvider).value;
    final SavedAddress? chosen = chosenSavedAddress(
      checkout,
      saved,
      lastUsedId: lastUsed,
    );

    Widget heading(String text) => Padding(
      padding: const EdgeInsets.only(top: AppSpacing.md, bottom: AppSpacing.sm),
      child: Text(
        text,
        style: theme.textTheme.titleSmall?.copyWith(
          fontWeight: FontWeight.w700,
        ),
      ),
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        DeliveryModeCards(
          selected: checkout.delivery,
          pickupInStore: options.pickupInStore,
          stationsOffered: options.hasStations,
          onSelected: controller.selectDelivery,
        ),
        const DeliveryLoadNotice(),
        switch (checkout.delivery) {
          DeliveryOption.delivery => Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              heading('Deliver to'),
              if (savedAsync.isLoading && saved.isEmpty) ...<Widget>[
                Semantics(
                  label: 'Loading your addresses',
                  child: const LinearProgressIndicator(minHeight: 2),
                ),
                const SizedBox(height: AppSpacing.sm),
              ],
              for (final SavedAddress a in saved) ...<Widget>[
                SavedAddressCard(
                  address: a,
                  selected: a.id == chosen?.id,
                  onTap: () => controller.chooseSavedAddress(a.id),
                ),
                const SizedBox(height: AppSpacing.sm),
              ],
              AddChoiceCard(
                key: const Key('use-new-address'),
                label: saved.isEmpty
                    ? 'Add your address at checkout'
                    : 'A new address — add it at checkout',
                selected: chosen == null,
                onTap: controller.useNewAddress,
              ),
            ],
          ),
          DeliveryOption.pickup => Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              heading('Collect from'),
              ChosenBranchCard(
                branch: checkout.branch,
                onChoose: () async {
                  final PickupBranch? b = await showBranchPickerSheet(
                    context,
                    selectedId: checkout.branch?.id,
                  );
                  if (b != null) controller.chooseBranch(b);
                },
              ),
            ],
          ),
          DeliveryOption.station => Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              heading('Collect from'),
              ChosenStationCard(
                station: options.station(checkout.stationId),
                onChoose: () async {
                  final PickupStation? s = await showStationPickerSheet(
                    context,
                    stations: options.stations,
                    selectedId: checkout.stationId,
                  );
                  if (s != null) controller.selectStation(s.id);
                },
              ),
            ],
          ),
        },
        const SizedBox(height: AppSpacing.lg),
        FilledButton(
          key: const Key('delivery-choice-done'),
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Done'),
        ),
      ],
    );
  }
}
