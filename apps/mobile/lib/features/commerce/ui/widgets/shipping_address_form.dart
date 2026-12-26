import 'package:flutter/material.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../account/ui/widgets/validators.dart';
import '../../domain/checkout_draft.dart';
import '../../domain/delivery_options.dart';
import '../../../ui_kit/form_list.dart';

/// Who is receiving the order and — for a typed address — where it goes.
///
/// The choices themselves (which saved address, which branch, which station)
/// are made on cards by the checkout screen and passed in; this form holds
/// the fields that are typed, and turns the whole choice into one
/// [ShippingAddress] through [ShippingAddressFormState.read].
///
/// Field lengths mirror `ShippingAddressDto` so a mistake is caught here
/// rather than after a round trip — but the server validates regardless, and
/// its message wins if the two ever disagree.
class ShippingAddressForm extends StatefulWidget {
  const ShippingAddressForm({
    super.key,
    required this.delivery,
    this.enabled = true,
    this.initialName,
    this.savedAddress,
    this.contactSeed,
    this.branch,
    this.station,
    this.onCountyChanged,
  });

  final DeliveryOption delivery;

  /// The saved address chosen for home delivery. While set (and delivery is
  /// selected), nothing is typed: [ShippingAddressFormState.read] returns it.
  final SavedAddress? savedAddress;

  /// Name and phone to start the typed fields from, once, when they are
  /// empty — usually the customer's preferred saved address.
  final ShippingAddress? contactSeed;

  /// The branch chosen for [DeliveryOption.pickup].
  final PickupBranch? branch;

  /// The station chosen for [DeliveryOption.station].
  final PickupStation? station;

  /// Called as the delivery county changes — typed, or from the saved
  /// address — so checkout can show the zone's fee and same-day.
  final ValueChanged<String>? onCountyChanged;

  /// False once the order exists — the address is recorded on it server-side
  /// and cannot be changed without placing a different order.
  final bool enabled;

  /// The signed-in customer's name, used as a starting point.
  final String? initialName;

  @override
  State<ShippingAddressForm> createState() => ShippingAddressFormState();
}

class ShippingAddressFormState extends State<ShippingAddressForm> {
  final GlobalKey<FormState> _formKey = GlobalKey<FormState>();
  final TextEditingController _name = TextEditingController();
  final TextEditingController _phone = TextEditingController();
  final TextEditingController _address = TextEditingController();
  final TextEditingController _city = TextEditingController();
  final TextEditingController _county = TextEditingController();
  final TextEditingController _postal = TextEditingController();

  bool get _usesSaved =>
      widget.delivery == DeliveryOption.delivery && widget.savedAddress != null;

  @override
  void initState() {
    super.initState();
    _seedContact();
    _county.addListener(_countyChanged);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _reportCounty();
    });
  }

  @override
  void didUpdateWidget(ShippingAddressForm oldWidget) {
    super.didUpdateWidget(oldWidget);
    _seedContact();
    if (oldWidget.savedAddress?.id != widget.savedAddress?.id ||
        oldWidget.delivery != widget.delivery) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _reportCounty();
      });
    }
  }

  void _seedContact() {
    final ShippingAddress? seed = widget.contactSeed;
    if (_name.text.isEmpty) {
      final String? name = seed?.name ?? widget.initialName;
      if (name != null) _name.text = name;
    }
    if (_phone.text.isEmpty && seed != null) _phone.text = seed.phone;
  }

  void _countyChanged() {
    if (!_usesSaved) widget.onCountyChanged?.call(_county.text);
  }

  void _reportCounty() => widget.onCountyChanged?.call(
    _usesSaved ? widget.savedAddress!.shipping.county : _county.text,
  );

  @override
  void dispose() {
    _county.removeListener(_countyChanged);
    _name.dispose();
    _phone.dispose();
    _address.dispose();
    _city.dispose();
    _county.dispose();
    _postal.dispose();
    super.dispose();
  }

  /// The phone to prefill the M-Pesa field with. Empty until there is one.
  String get phone =>
      _usesSaved ? widget.savedAddress!.shipping.phone : _phone.text.trim();

  /// The saved address the order goes to, or null when one was typed.
  String? get selectedAddressId => _usesSaved ? widget.savedAddress!.id : null;

  /// The pickup station chosen, when [DeliveryOption.station] is selected.
  String? get selectedStationId =>
      widget.delivery == DeliveryOption.station ? widget.station?.id : null;

  /// The branch chosen, when [DeliveryOption.pickup] is selected.
  String? get selectedBranchId =>
      widget.delivery == DeliveryOption.pickup ? widget.branch?.id : null;

  /// Validates and returns the payload, or null when something is missing.
  ///
  /// For pickup this is the branch's address under the customer's name — the
  /// same mapping the web checkout uses, so an order reads identically
  /// wherever it was placed.
  ShippingAddress? read() {
    if (!validateForm(_formKey)) return null;

    switch (widget.delivery) {
      case DeliveryOption.station:
        return widget.station?.toShipping(
          name: _name.text.trim(),
          phone: _phone.text.trim(),
        );
      case DeliveryOption.pickup:
        return widget.branch?.toShipping(
          name: _name.text.trim(),
          phone: _phone.text.trim(),
        );
      case DeliveryOption.delivery:
        if (_usesSaved) return widget.savedAddress!.shipping;
        return ShippingAddress(
          name: _name.text.trim(),
          phone: _phone.text.trim(),
          address: _address.text.trim(),
          city: _city.text.trim(),
          county: _county.text.trim(),
          postal: _postal.text.trim().isEmpty ? null : _postal.text.trim(),
        );
    }
  }

  /// True when pickup is selected but no branch has been chosen — the one
  /// failure [read] cannot express through the form validator.
  bool get isMissingBranch =>
      widget.delivery == DeliveryOption.pickup && widget.branch == null;

  /// True when a pickup station is selected as the option but none is chosen.
  bool get isMissingStation =>
      widget.delivery == DeliveryOption.station && widget.station == null;

  @override
  Widget build(BuildContext context) {
    final bool isPickup = widget.delivery != DeliveryOption.delivery;

    return Form(
      key: _formKey,
      child: _usesSaved
          // The saved address card above is the whole answer.
          ? const SizedBox(width: double.infinity)
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                _Field(
                  fieldKey: const Key('address-name'),
                  controller: _name,
                  label: 'Full name',
                  enabled: widget.enabled,
                  textCapitalization: TextCapitalization.words,
                  validator: (String? v) => _length(v, 2, 120, 'a name'),
                ),
                _Field(
                  fieldKey: const Key('address-phone'),
                  controller: _phone,
                  label: 'Phone number',
                  hint: '07XX XXX XXX',
                  enabled: widget.enabled,
                  keyboardType: TextInputType.phone,
                  textInputAction: isPickup
                      ? TextInputAction.done
                      : TextInputAction.next,
                  validator: Validators.addressPhone,
                ),
                if (!isPickup) ...<Widget>[
                  _Field(
                    fieldKey: const Key('address-street'),
                    controller: _address,
                    label: 'Street address',
                    hint: 'Building, street, estate',
                    enabled: widget.enabled,
                    validator: (String? v) => _length(v, 3, 240, 'an address'),
                  ),
                  _Field(
                    fieldKey: const Key('address-city'),
                    controller: _city,
                    label: 'City or town',
                    enabled: widget.enabled,
                    textCapitalization: TextCapitalization.words,
                    validator: (String? v) => _length(v, 2, 120, 'a city'),
                  ),
                  _Field(
                    fieldKey: const Key('address-county'),
                    controller: _county,
                    label: 'County',
                    enabled: widget.enabled,
                    textCapitalization: TextCapitalization.words,
                    validator: (String? v) => _length(v, 2, 120, 'a county'),
                  ),
                  _Field(
                    fieldKey: const Key('address-postal'),
                    controller: _postal,
                    label: 'Postal code (optional)',
                    enabled: widget.enabled,
                    keyboardType: TextInputType.number,
                    textInputAction: TextInputAction.done,
                    validator: (String? v) =>
                        (v != null && v.trim().length > 20)
                        ? 'Postal code is too long.'
                        : null,
                  ),
                ],
              ],
            ),
    );
  }

  static String? _length(String? value, int min, int max, String what) {
    final String text = (value ?? '').trim();
    if (text.length < min) return 'Please enter $what.';
    if (text.length > max) return 'That is too long — $max characters at most.';
    return null;
  }
}

class _Field extends StatelessWidget {
  const _Field({
    required this.controller,
    required this.label,
    required this.validator,
    this.fieldKey,
    this.hint,
    this.enabled = true,
    this.keyboardType,
    this.textCapitalization = TextCapitalization.none,
    this.textInputAction = TextInputAction.next,
  });

  final Key? fieldKey;
  final TextEditingController controller;
  final String label;
  final String? hint;
  final bool enabled;
  final TextInputType? keyboardType;
  final TextCapitalization textCapitalization;

  /// Next by default so Return walks the form; the last field says Done.
  final TextInputAction textInputAction;
  final String? Function(String?) validator;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: AppSpacing.md),
    child: TextFormField(
      autovalidateMode: AutovalidateMode.onUserInteractionIfError,
      key: fieldKey,
      controller: controller,
      enabled: enabled,
      keyboardType: keyboardType,
      textCapitalization: textCapitalization,
      textInputAction: textInputAction,
      // The iOS phone and number pads have no Return key, so a tap anywhere
      // else is the only way to put the keyboard away.
      onTapOutside: (_) => FocusManager.instance.primaryFocus?.unfocus(),
      validator: validator,
      decoration: InputDecoration(labelText: label, hintText: hint),
    ),
  );
}
