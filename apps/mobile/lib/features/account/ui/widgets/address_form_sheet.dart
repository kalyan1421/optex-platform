import 'package:flutter/material.dart';

import '../../../../core/network/api_exception.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/address.dart';
import 'auth_scaffold.dart' show FormErrorBanner;
import 'kenya_counties.dart';
import 'validators.dart';

/// Add / edit form for a saved address, presented as a modal sheet.
///
/// A sheet rather than a route: `Routes` has no constant for an address form
/// and inventing a path literal would break the single-source-of-truth rule
/// that keeps deep links honest. [onSave] makes the API call; the sheet stays
/// open while it runs and when it fails, so nothing typed is lost. For the same
/// reason only its close button and Back shut it: it used to follow a finger
/// scrolling back up the form, and take the address with it. Returns true once
/// saved.
Future<bool> showAddressFormSheet(
  BuildContext context, {
  required Future<void> Function(AddressInput input) onSave,
  Address? existing,
  bool forceDefault = false,
}) async {
  final bool? saved = await showModalBottomSheet<bool>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    useSafeArea: true,
    enableDrag: false,
    isDismissible: false,
    builder: (BuildContext ctx) => _AddressFormSheet(
      onSave: onSave,
      existing: existing,
      forceDefault: forceDefault,
    ),
  );
  return saved ?? false;
}

class _AddressFormSheet extends StatefulWidget {
  const _AddressFormSheet({
    required this.onSave,
    this.existing,
    this.forceDefault = false,
  });

  final Future<void> Function(AddressInput input) onSave;
  final Address? existing;

  /// True when this is the customer's first address: it will be the default
  /// whatever the switch says, so the switch is locked on rather than offering
  /// a choice that the server would overrule anyway.
  final bool forceDefault;

  /// The default cannot be switched off here, only moved to another address:
  /// an account with addresses and no default has nothing to fill in at
  /// checkout.
  bool get lockDefault => forceDefault || (existing?.isDefault ?? false);

  @override
  State<_AddressFormSheet> createState() => _AddressFormSheetState();
}

class _AddressFormSheetState extends State<_AddressFormSheet> {
  final GlobalKey<FormState> _formKey = GlobalKey<FormState>();

  late final TextEditingController _label = TextEditingController(
    text: widget.existing?.label ?? '',
  );
  late final TextEditingController _name = TextEditingController(
    text: widget.existing?.name ?? '',
  );
  late final TextEditingController _phone = TextEditingController(
    text: widget.existing?.phone ?? '',
  );
  late final TextEditingController _address = TextEditingController(
    text: widget.existing?.address ?? '',
  );
  late final TextEditingController _city = TextEditingController(
    text: widget.existing?.city ?? '',
  );
  late final TextEditingController _postal = TextEditingController(
    text: widget.existing?.postal ?? '',
  );

  late String? _county = _initialCounty;
  late bool _isDefault = widget.lockDefault;

  bool _saving = false;
  String? _error;
  final GlobalKey _saveKey = GlobalKey();

  /// A county saved before this list existed (or typed on the web) may not be
  /// in it. Leaving the picker unset is better than silently rewriting the
  /// customer's address to the first entry.
  String? get _initialCounty {
    final String? saved = widget.existing?.county;
    if (saved == null || saved.isEmpty) return null;
    return kenyaCounties.contains(saved) ? saved : null;
  }

  @override
  void dispose() {
    _label.dispose();
    _name.dispose();
    _phone.dispose();
    _address.dispose();
    _city.dispose();
    _postal.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_saving) return;
    if (!validateForm(_formKey)) return;
    FocusScope.of(context).unfocus();
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.onSave(
        AddressInput(
          label: _label.text,
          name: _name.text,
          phone: _phone.text,
          address: _address.text,
          city: _city.text,
          county: _county ?? '',
          postal: _postal.text,
          isDefault: _isDefault,
        ),
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      if (mounted) {
        setState(() {
          _saving = false;
          _error = e.message;
        });
        // The message pushes the button down; keep both in sight.
        WidgetsBinding.instance.addPostFrameCallback((_) {
          final BuildContext? button = _saveKey.currentContext;
          if (button != null && button.mounted) {
            showOnPage(button, alignment: 1);
          }
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final bool editing = widget.existing != null;

    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: FractionallySizedBox(
        heightFactor: 0.92,
        child: Column(
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.md,
                AppSpacing.md,
                AppSpacing.sm,
                0,
              ),
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      editing ? 'Edit address' : 'Add an address',
                      style: theme.textTheme.titleLarge?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  IconButton(
                    onPressed: () => Navigator.of(context).pop(),
                    icon: const Icon(AppIcons.close),
                    tooltip: 'Cancel',
                  ),
                ],
              ),
            ),
            Expanded(
              child: Form(
                key: _formKey,
                child: FormListView(
                  padding: EdgeInsets.fromLTRB(
                    AppSpacing.md,
                    AppSpacing.md,
                    AppSpacing.md,
                    AppSpacing.lg + MediaQuery.paddingOf(context).bottom,
                  ),
                  children: <Widget>[
                    TextFormField(
                      autovalidateMode:
                          AutovalidateMode.onUserInteractionIfError,
                      controller: _label,
                      textCapitalization: TextCapitalization.words,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Label (optional)',
                        hintText: 'Home, Office…',
                        prefixIcon: Icon(AppIcons.tag),
                      ),
                      validator: (String? v) =>
                          Validators.optionalMaxLength(v, 'Label', 60),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    TextFormField(
                      autovalidateMode:
                          AutovalidateMode.onUserInteractionIfError,
                      controller: _name,
                      textCapitalization: TextCapitalization.words,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Recipient name',
                        prefixIcon: Icon(AppIcons.user),
                      ),
                      validator: Validators.required(
                        'a recipient name',
                        max: 120,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    TextFormField(
                      autovalidateMode:
                          AutovalidateMode.onUserInteractionIfError,
                      controller: _phone,
                      keyboardType: TextInputType.phone,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Contact phone',
                        hintText: '+254712345678',
                        prefixIcon: Icon(AppIcons.phone),
                      ),
                      validator: Validators.addressPhone,
                    ),
                    const SizedBox(height: AppSpacing.md),
                    TextFormField(
                      autovalidateMode:
                          AutovalidateMode.onUserInteractionIfError,
                      controller: _address,
                      textCapitalization: TextCapitalization.sentences,
                      textInputAction: TextInputAction.next,
                      maxLines: 2,
                      minLines: 1,
                      decoration: const InputDecoration(
                        labelText: 'Street, building, estate',
                        hintText: 'Moi Avenue, Bruce House, 4th Floor',
                        hintMaxLines: 1,
                        prefixIcon: Icon(PhosphorIconsLight.house),
                      ),
                      validator: Validators.required(
                        'a street address',
                        min: 3,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    TextFormField(
                      autovalidateMode:
                          AutovalidateMode.onUserInteractionIfError,
                      controller: _city,
                      textCapitalization: TextCapitalization.words,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'City / town',
                        prefixIcon: Icon(PhosphorIconsLight.buildings),
                      ),
                      validator: Validators.required(
                        'a city or town',
                        max: 120,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    DropdownButtonFormField<String>(
                      autovalidateMode:
                          AutovalidateMode.onUserInteractionIfError,
                      initialValue: _county,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'County',
                        prefixIcon: Icon(AppIcons.map),
                      ),
                      items: <DropdownMenuItem<String>>[
                        for (final String county in kenyaCounties)
                          DropdownMenuItem<String>(
                            value: county,
                            child: Text(
                              county,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                      ],
                      onChanged: (String? value) =>
                          setState(() => _county = value),
                      validator: (String? value) =>
                          (value == null || value.isEmpty)
                          ? 'Choose a county'
                          : null,
                    ),
                    const SizedBox(height: AppSpacing.md),
                    TextFormField(
                      autovalidateMode:
                          AutovalidateMode.onUserInteractionIfError,
                      controller: _postal,
                      keyboardType: TextInputType.number,
                      textInputAction: TextInputAction.done,
                      decoration: const InputDecoration(
                        labelText: 'Postal code (optional)',
                        hintText: '00100',
                        prefixIcon: Icon(PhosphorIconsLight.mailbox),
                      ),
                      validator: (String? v) =>
                          Validators.optionalMaxLength(v, 'Postal code', 20),
                      onFieldSubmitted: (_) => _submit(),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    SwitchListTile.adaptive(
                      value: _isDefault,
                      onChanged: widget.lockDefault
                          ? null
                          : (bool value) => setState(() => _isDefault = value),
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Use as my default address'),
                      subtitle: Text(
                        widget.forceDefault
                            ? 'Your first address is always the default.'
                            : widget.lockDefault
                            ? 'This is your default. To change it, make '
                                  'another address the default.'
                            : 'Pre-filled at checkout.',
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.outline,
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    if (_error != null) FormErrorBanner(message: _error!),
                    BusyButton(
                      key: _saveKey,
                      label: editing ? 'Save changes' : 'Save address',
                      busyLabel: 'Saving…',
                      busy: _saving,
                      onPressed: _submit,
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
