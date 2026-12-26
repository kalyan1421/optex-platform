import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/providers.dart' show OwnValue;
import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/address.dart';
import '../state/account_providers.dart';
import 'widgets/address_form_sheet.dart';
import '../../../core/reloading.dart';

/// Saved delivery addresses: list, add, edit, delete, set default.
///
/// The one rule that shapes this screen is P0-6's: **deleting the default
/// address forces choosing a replacement.** An account with addresses but no
/// default leaves checkout with nothing to pre-fill, which is a bug the
/// customer cannot see until they are already trying to pay.
class AddressesScreen extends ConsumerWidget {
  const AddressesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<List<Address>> addresses = ref.watch(addressesProvider);
    final List<Address>? items = addresses.ownValue;

    final Widget body;
    if (items != null && items.isEmpty) {
      body = AnimatedEmptyState(
        art: EmptyArt.addresses,
        title: 'No saved addresses',
        message:
            'Save where you would like your glasses delivered and checkout '
            'will fill it in for you.',
        action: FilledButton.icon(
          key: const Key('addresses-add-first'),
          onPressed: () => _add(context, ref, isFirst: true),
          icon: const Icon(AppIcons.plus),
          label: const Text('Add an address'),
        ),
      );
    } else if (items != null) {
      // Default first, so the one checkout uses is the one seen first.
      final List<Address> sorted = <Address>[
        ...items.where((Address a) => a.isDefault),
        ...items.where((Address a) => !a.isDefault),
      ];
      body = RefreshIndicator(
        onRefresh: () => pullToRefresh(
          context,
          ref.read(addressesProvider.notifier).refresh,
        ),
        child: ListView.separated(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(AppSpacing.md),
          itemCount: sorted.length,
          separatorBuilder: (_, _) => const SizedBox(height: AppSpacing.md),
          itemBuilder: (BuildContext context, int index) {
            final Widget card = _AddressCard(
              key: ValueKey<String>(sorted[index].id),
              address: sorted[index],
              others: sorted
                  .where((Address a) => a.id != sorted[index].id)
                  .toList(),
            );
            return index < 6 ? FadeSlideIn(index: index, child: card) : card;
          },
        ),
      );
    } else if (addresses.ownError != null) {
      body = AppErrorView(
        error: addresses.ownError!,
        onRetry: () => ref.read(addressesProvider.notifier).refresh(),
      );
    } else {
      body = const ShimmerList(
        count: 3,
        semanticLabel: 'Loading your addresses',
      );
    }

    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.account),
        title: const Text('Delivery addresses'),
      ),
      body: SafeArea(bottom: false, child: body),
      bottomNavigationBar: (items?.isNotEmpty ?? false)
          ? StickyActionBar(
              primary: FilledButton.icon(
                key: const Key('addresses-add'),
                onPressed: () => _add(context, ref, isFirst: false),
                icon: const Icon(AppIcons.plus, size: 18),
                label: const Text('Add a new address'),
              ),
            )
          : null,
    );
  }

  Future<void> _add(
    BuildContext context,
    WidgetRef ref, {
    required bool isFirst,
  }) async {
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    final bool saved = await showAddressFormSheet(
      context,
      forceDefault: isFirst,
      onSave: ref.read(addressesProvider.notifier).create,
    );
    if (!saved) return;
    messenger.showSnackBar(const SnackBar(content: Text('Address saved')));
  }
}

/// What the actions sheet hands back.
enum _Action { edit, makeDefault, remove }

IconData _labelIcon(Address address) {
  final String l = (address.label ?? '').trim().toLowerCase();
  if (l == 'home') return PhosphorIconsLight.house;
  if (l == 'work' || l == 'office') return PhosphorIconsLight.briefcase;
  return AppIcons.pin;
}

class _AddressCard extends ConsumerStatefulWidget {
  const _AddressCard({super.key, required this.address, required this.others});

  final Address address;

  /// Every other saved address — the candidates for a replacement default.
  final List<Address> others;

  @override
  ConsumerState<_AddressCard> createState() => _AddressCardState();
}

class _AddressCardState extends ConsumerState<_AddressCard> {
  bool _busy = false;

  Future<void> _run(
    Future<void> Function() action,
    String successMessage,
  ) async {
    if (_busy) return;
    setState(() => _busy = true);
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    try {
      await action();
      messenger.showSnackBar(SnackBar(content: Text(successMessage)));
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      messenger.showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _openActions() async {
    final Address address = widget.address;
    final _Action? action = await showOptexSheet<_Action>(
      context,
      title: address.title,
      scrollable: false,
      child: Builder(
        builder: (BuildContext ctx) => Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            _SheetAction(
              key: const Key('address-action-edit'),
              icon: AppIcons.edit,
              label: 'Edit address',
              onTap: () => Navigator.of(ctx).pop(_Action.edit),
            ),
            if (!address.isDefault)
              _SheetAction(
                key: const Key('address-action-default'),
                icon: PhosphorIconsLight.star,
                label: 'Use as my default',
                onTap: () => Navigator.of(ctx).pop(_Action.makeDefault),
              ),
            _SheetAction(
              key: const Key('address-action-remove'),
              icon: AppIcons.trash,
              label: 'Remove address',
              danger: true,
              onTap: () => Navigator.of(ctx).pop(_Action.remove),
            ),
          ],
        ),
      ),
    );
    if (action == null || !mounted) return;
    switch (action) {
      case _Action.edit:
        await _edit();
      case _Action.makeDefault:
        await _setDefault();
      case _Action.remove:
        await _delete();
    }
  }

  Future<void> _edit() async {
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    final AddressesController addresses = ref.read(addressesProvider.notifier);
    final String id = widget.address.id;
    final bool saved = await showAddressFormSheet(
      context,
      existing: widget.address,
      onSave: (AddressInput input) => addresses.edit(id, input),
    );
    if (!saved) return;
    messenger.showSnackBar(const SnackBar(content: Text('Address updated')));
  }

  Future<void> _setDefault() => _run(
    () => ref.read(addressesProvider.notifier).setDefault(widget.address.id),
    'Default address updated',
  );

  Future<void> _delete() async {
    final Address address = widget.address;

    // The only case that needs no replacement is the last address standing:
    // there is nothing to promote, and refusing the delete would trap the
    // customer with an address they no longer want.
    if (!address.isDefault || widget.others.isEmpty) {
      final bool confirmed = await showChoiceSheet(
        context,
        title: 'Remove this address?',
        message:
            '${address.title}, ${address.formatted}.\n\n'
            'Orders already placed keep their own copy of the address.',
        secondaryLabel: 'Keep it',
        primaryLabel: 'Remove',
        icon: AppIcons.trash,
      );
      if (!confirmed || !mounted) return;
      await _run(
        () => ref.read(addressesProvider.notifier).remove(address.id),
        'Address removed',
      );
      return;
    }

    final String? replacementId = await showOptexSheet<String>(
      context,
      title: 'Choose a new default',
      child: _ChooseReplacement(candidates: widget.others),
    );
    if (replacementId == null || !mounted) return;

    await _run(
      () => ref
          .read(addressesProvider.notifier)
          .remove(address.id, replacementDefaultId: replacementId),
      'Address removed and default updated',
    );
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Address address = widget.address;
    final TextStyle? muted = theme.textTheme.bodySmall?.copyWith(
      color: theme.colorScheme.onSurfaceVariant,
    );

    return Container(
      decoration: BoxDecoration(
        color: theme.colorScheme.surface,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(
          color: address.isDefault
              ? theme.colorScheme.primary.withValues(alpha: 0.5)
              : theme.dividerColor,
        ),
      ),
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.sm + AppSpacing.xs,
        AppSpacing.xs,
        AppSpacing.md,
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.only(top: AppSpacing.xs),
            child: Icon(
              _labelIcon(address),
              size: 22,
              color: theme.colorScheme.primary,
            ),
          ),
          const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.xs),
                  child: Wrap(
                    spacing: AppSpacing.sm,
                    runSpacing: AppSpacing.xs,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: <Widget>[
                      Text(
                        address.title,
                        style: theme.textTheme.titleSmall?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      if (address.isDefault)
                        const TagChip(
                          key: Key('address-default-tag'),
                          label: 'Default',
                          icon: AppIcons.check,
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                // Without a label the name is already the heading.
                if (address.title != address.name)
                  Text(address.name, style: theme.textTheme.bodyMedium),
                Text(address.formatted, style: muted),
                const SizedBox(height: 2),
                Row(
                  children: <Widget>[
                    Icon(
                      AppIcons.phone,
                      size: 14,
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                    const SizedBox(width: AppSpacing.xs),
                    Flexible(child: Text(address.phone, style: muted)),
                  ],
                ),
                if (_busy)
                  const Padding(
                    padding: EdgeInsets.only(top: AppSpacing.sm),
                    child: LinearProgressIndicator(minHeight: 2),
                  ),
              ],
            ),
          ),
          IconButton(
            key: ValueKey<String>('address-more-${address.id}'),
            tooltip: 'Address options',
            onPressed: _busy ? null : _openActions,
            icon: const Icon(PhosphorIconsLight.dotsThreeVertical),
          ),
        ],
      ),
    );
  }
}

class _SheetAction extends StatelessWidget {
  const _SheetAction({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
    this.danger = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Color color = danger
        ? theme.colorScheme.error
        : theme.colorScheme.onSurface;
    return ButtonInk(
      onTap: onTap,
      borderRadius: BorderRadius.circular(AppRadius.md),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: AppSpacing.minTapTarget),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.sm,
            vertical: AppSpacing.sm,
          ),
          child: Row(
            children: <Widget>[
              Icon(icon, size: 22, color: color),
              const SizedBox(width: AppSpacing.md),
              Expanded(
                child: Text(
                  label,
                  style: theme.textTheme.bodyLarge?.copyWith(color: color),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Forces a replacement default before the current one can be deleted.
///
/// There is no "delete anyway" escape: dismissing cancels the delete outright,
/// which is the point — the choice is *which* address becomes the default, not
/// *whether* to have one (P0-6).
class _ChooseReplacement extends StatefulWidget {
  const _ChooseReplacement({required this.candidates});

  final List<Address> candidates;

  @override
  State<_ChooseReplacement> createState() => _ChooseReplacementState();
}

class _ChooseReplacementState extends State<_ChooseReplacement> {
  String? _selected;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text(
          'This is your default delivery address. Pick which one takes over '
          'before removing it.',
          style: theme.textTheme.bodyMedium?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        // Selection state lives on the RadioGroup ancestor; the tiles carry
        // only their value. `RadioListTile.groupValue`/`onChanged` were
        // deprecated after Flutter 3.32.
        RadioGroup<String>(
          groupValue: _selected,
          onChanged: (String? value) => setState(() => _selected = value),
          child: Column(
            children: <Widget>[
              for (final Address candidate in widget.candidates)
                RadioListTile<String>(
                  value: candidate.id,
                  contentPadding: EdgeInsets.zero,
                  title: Text(
                    candidate.title,
                    style: theme.textTheme.bodyMedium?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                    overflow: TextOverflow.ellipsis,
                  ),
                  subtitle: Text(
                    candidate.formatted,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        FilledButton(
          key: const Key('address-replace-confirm'),
          onPressed: _selected == null
              ? null
              : () => Navigator.of(context).pop(_selected),
          child: const Text('Make it default and remove'),
        ),
        const SizedBox(height: AppSpacing.sm),
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
      ],
    );
  }
}
