import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/network/api_exception.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../clinical/ui/widgets/health_consent_gate.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../data/lens_power_repository.dart';
import '../../data/manual_power.dart';
import '../../domain/lens_option.dart';

/// "Type it in": the customer copies their prescription into a Right / Left
/// table, and Save stores it (`POST /prescriptions/manual`).
///
/// Pops with the saved [SavedPrescriptionRef], or null if they leave.
class ManualPowerScreen extends ConsumerStatefulWidget {
  const ManualPowerScreen({
    super.key,
    required this.productName,
    required this.lensName,
  });

  /// The frame and lens type this power is for, shown so the customer knows
  /// what they are filling it in for.
  final String productName;
  final String lensName;

  @override
  ConsumerState<ManualPowerScreen> createState() => _ManualPowerScreenState();
}

class _ManualPowerScreenState extends ConsumerState<ManualPowerScreen> {
  bool _same = false;
  bool _hasCyl = false;
  bool _pdPerEye = false;

  double? _sphR;
  double? _sphL;
  double? _cylR;
  double? _cylL;
  double? _addR;
  double? _addL;
  double? _pd;
  double? _pdR;
  double? _pdL;
  final TextEditingController _axisR = TextEditingController();
  final TextEditingController _axisL = TextEditingController();

  bool _saving = false;
  List<String> _problems = const <String>[];

  @override
  void dispose() {
    _axisR.dispose();
    _axisL.dispose();
    super.dispose();
  }

  ManualPowerInput _input() {
    final int? axisR = int.tryParse(_axisR.text.trim());
    final int? axisL = int.tryParse(_axisL.text.trim());
    final double? cylR = _hasCyl ? _cylR : null;
    return ManualPowerInput(
      sphereRight: _sphR,
      sphereLeft: _same ? _sphR : _sphL,
      cylRight: cylR,
      cylLeft: _hasCyl ? (_same ? _cylR : _cylL) : null,
      axisRight: _hasCyl ? axisR : null,
      axisLeft: _hasCyl ? (_same ? axisR : axisL) : null,
      addRight: _addR,
      addLeft: _same ? _addR : _addL,
      pd: _pdPerEye ? null : _pd,
      pdRight: _pdPerEye ? _pdR : null,
      pdLeft: _pdPerEye ? _pdL : null,
    );
  }

  Future<void> _save() async {
    if (_saving) return;
    FocusScope.of(context).unfocus();
    final ManualPowerInput input = _input();
    final List<String> problems = input.problems();
    if (problems.isNotEmpty) {
      setState(() => _problems = problems);
      return;
    }
    setState(() {
      _saving = true;
      _problems = const <String>[];
    });
    try {
      // Health-data consent, once per consent version. "Not now" keeps the
      // form as typed and saves nothing.
      if (!await ensureHealthConsent(context, ref)) {
        if (mounted) setState(() => _saving = false);
        return;
      }
      if (!mounted) return;
      final SavedPrescriptionRef saved = await ref
          .read(lensPowerRepositoryProvider)
          .saveManual(input);
      if (mounted) Navigator.of(context).pop(saved);
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      if (mounted) {
        setState(() {
          _saving = false;
          _problems = <String>[e.message];
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final String right = _same ? 'Both eyes' : 'Right eye';

    return Scaffold(
      appBar: AppBar(
        leading: IconButton(
          tooltip: 'Back',
          icon: const Icon(AppIcons.back),
          onPressed: () => Navigator.of(context).maybePop(),
        ),
        title: const Text('Type in your power'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(AppSpacing.md),
        children: <Widget>[
          _ForCard(productName: widget.productName, lensName: widget.lensName),
          const SizedBox(height: AppSpacing.md),
          Text(
            'Copy the numbers from your prescription. The right eye may be '
            'written as OD or R, and the left eye as OS or L.',
            style: theme.textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          SwitchListTile(
            key: const ValueKey<String>('same-power'),
            contentPadding: EdgeInsets.zero,
            value: _same,
            onChanged: (bool v) => setState(() => _same = v),
            title: const Text('Both eyes have the same power'),
          ),
          SwitchListTile(
            key: const ValueKey<String>('has-cylinder'),
            contentPadding: EdgeInsets.zero,
            value: _hasCyl,
            onChanged: (bool v) => setState(() => _hasCyl = v),
            title: const Text('My prescription has a cylinder (CYL)'),
            subtitle: const Text(
              'For astigmatism. It always comes with an axis.',
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          _Grid(
            columns: <String>[right, if (!_same) 'Left eye'],
            rows: <_GridRow>[
              _GridRow(
                label: 'SPH',
                cells: <Widget>[
                  _PowerPicker(
                    key: const ValueKey<String>('sph-right'),
                    title: '$right · Sphere (SPH)',
                    values: PowerScale.spheres,
                    value: _sphR,
                    anchor: 0,
                    format: formatPower,
                    onChanged: (double? v) => setState(() => _sphR = v),
                  ),
                  if (!_same)
                    _PowerPicker(
                      key: const ValueKey<String>('sph-left'),
                      title: 'Left eye · Sphere (SPH)',
                      values: PowerScale.spheres,
                      value: _sphL,
                      anchor: 0,
                      format: formatPower,
                      onChanged: (double? v) => setState(() => _sphL = v),
                    ),
                ],
              ),
              if (_hasCyl) ...<_GridRow>[
                _GridRow(
                  label: 'CYL',
                  cells: <Widget>[
                    _PowerPicker(
                      key: const ValueKey<String>('cyl-right'),
                      title: '$right · Cylinder (CYL)',
                      values: PowerScale.cylinders,
                      value: _cylR,
                      anchor: -PowerScale.step,
                      format: formatPower,
                      onChanged: (double? v) => setState(() => _cylR = v),
                    ),
                    if (!_same)
                      _PowerPicker(
                        key: const ValueKey<String>('cyl-left'),
                        title: 'Left eye · Cylinder (CYL)',
                        values: PowerScale.cylinders,
                        value: _cylL,
                        anchor: -PowerScale.step,
                        format: formatPower,
                        onChanged: (double? v) => setState(() => _cylL = v),
                      ),
                  ],
                ),
                _GridRow(
                  label: 'AXIS',
                  cells: <Widget>[
                    _AxisField(
                      key: const ValueKey<String>('axis-right'),
                      controller: _axisR,
                      label: '$right axis',
                    ),
                    if (!_same)
                      _AxisField(
                        key: const ValueKey<String>('axis-left'),
                        controller: _axisL,
                        label: 'Left eye axis',
                      ),
                  ],
                ),
              ],
              _GridRow(
                label: 'ADD',
                cells: <Widget>[
                  _PowerPicker(
                    key: const ValueKey<String>('add-right'),
                    title: '$right · Reading addition (ADD)',
                    values: PowerScale.adds,
                    value: _addR,
                    format: formatPower,
                    noneLabel: 'None',
                    onChanged: (double? v) => setState(() => _addR = v),
                  ),
                  if (!_same)
                    _PowerPicker(
                      key: const ValueKey<String>('add-left'),
                      title: 'Left eye · Reading addition (ADD)',
                      values: PowerScale.adds,
                      value: _addL,
                      format: formatPower,
                      noneLabel: 'None',
                      onChanged: (double? v) => setState(() => _addL = v),
                    ),
                ],
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.lg),
          Text(
            'Pupillary distance (PD)',
            style: theme.textTheme.titleSmall?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
          Text(
            "Optional. Leave it out if it isn't on your prescription.",
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          SwitchListTile(
            key: const ValueKey<String>('pd-per-eye'),
            contentPadding: EdgeInsets.zero,
            value: _pdPerEye,
            onChanged: (bool v) => setState(() => _pdPerEye = v),
            title: const Text('My PD is written for each eye'),
          ),
          if (_pdPerEye)
            _Grid(
              columns: const <String>['Right eye', 'Left eye'],
              rows: <_GridRow>[
                _GridRow(
                  label: 'PD',
                  cells: <Widget>[
                    _PowerPicker(
                      key: const ValueKey<String>('pd-right'),
                      title: 'Right eye · PD (mm)',
                      values: PowerScale.pdsPerEye,
                      value: _pdR,
                      anchor: 31,
                      format: formatPd,
                      noneLabel: 'Not given',
                      onChanged: (double? v) => setState(() => _pdR = v),
                    ),
                    _PowerPicker(
                      key: const ValueKey<String>('pd-left'),
                      title: 'Left eye · PD (mm)',
                      values: PowerScale.pdsPerEye,
                      value: _pdL,
                      anchor: 31,
                      format: formatPd,
                      noneLabel: 'Not given',
                      onChanged: (double? v) => setState(() => _pdL = v),
                    ),
                  ],
                ),
              ],
            )
          else
            _Grid(
              columns: const <String>['Both eyes'],
              rows: <_GridRow>[
                _GridRow(
                  label: 'PD',
                  cells: <Widget>[
                    _PowerPicker(
                      key: const ValueKey<String>('pd-single'),
                      title: 'PD (mm)',
                      values: PowerScale.pds,
                      value: _pd,
                      anchor: 62,
                      format: formatPd,
                      noneLabel: 'Not given',
                      onChanged: (double? v) => setState(() => _pd = v),
                    ),
                  ],
                ),
              ],
            ),
          const SizedBox(height: AppSpacing.md),
          Text(
            'Our team reviews typed-in prescriptions before your lenses are '
            'made.',
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
      // Problems sit above the button, so they show wherever the customer
      // has scrolled to.
      bottomNavigationBar: StickyActionBar(
        summary: _problems.isEmpty ? null : _Problems(problems: _problems),
        primary: FilledButton(
          key: const ValueKey<String>('save-power'),
          onPressed: _saving ? null : _save,
          child: Text(_saving ? 'Saving…' : 'Save my power'),
        ),
      ),
    );
  }
}

/// What this power is for: the frame and the lens type.
class _ForCard extends StatelessWidget {
  const _ForCard({required this.productName, required this.lensName});

  final String productName;
  final String lensName;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(AppRadius.md),
        border: Border.all(color: theme.dividerColor),
      ),
      child: Row(
        children: <Widget>[
          Icon(AppIcons.eyeglasses, color: theme.colorScheme.primary),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  'For $productName',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodyMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                Text(
                  '$lensName lenses',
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

class _GridRow {
  const _GridRow({required this.label, required this.cells});

  final String label;
  final List<Widget> cells;
}

/// A bordered table: a narrow label column, then one column per eye.
class _Grid extends StatelessWidget {
  const _Grid({required this.columns, required this.rows});

  final List<String> columns;
  final List<_GridRow> rows;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final TextStyle? head = theme.textTheme.labelMedium?.copyWith(
      fontWeight: FontWeight.w700,
      color: theme.colorScheme.onSurfaceVariant,
    );
    Widget pad(Widget child) =>
        Padding(padding: const EdgeInsets.all(AppSpacing.xs), child: child);
    return Container(
      padding: const EdgeInsets.all(AppSpacing.xs),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(AppRadius.md),
        border: Border.all(color: theme.dividerColor),
      ),
      child: Table(
        defaultVerticalAlignment: TableCellVerticalAlignment.middle,
        columnWidths: const <int, TableColumnWidth>{0: IntrinsicColumnWidth()},
        children: <TableRow>[
          TableRow(
            children: <Widget>[
              const SizedBox.shrink(),
              for (final String c in columns)
                pad(Text(c, style: head, textAlign: TextAlign.center)),
            ],
          ),
          for (final _GridRow r in rows)
            TableRow(
              children: <Widget>[
                pad(Text(r.label, style: head)),
                for (final Widget cell in r.cells) pad(cell),
              ],
            ),
        ],
      ),
    );
  }
}

/// A field that opens a sheet of values stepping evenly (0.25 D, 0.5 mm),
/// scrolled to the current value or [anchor] so 0.00 is not a long scroll
/// away. With [noneLabel] the field is optional and can be cleared.
class _PowerPicker extends StatelessWidget {
  const _PowerPicker({
    super.key,
    required this.title,
    required this.values,
    required this.value,
    required this.format,
    required this.onChanged,
    this.anchor,
    this.noneLabel,
  });

  final String title;
  final List<double> values;
  final double? value;
  final double? anchor;
  final String Function(double?) format;
  final String? noneLabel;
  final ValueChanged<double?> onChanged;

  static const double _rowHeight = AppSpacing.minTapTarget;

  Future<void> _open(BuildContext context) async {
    final List<double?> options = <double?>[
      if (noneLabel != null) null,
      ...values,
    ];
    final double? target = value ?? anchor;
    final int at = target == null ? 0 : math.max(0, options.indexOf(target));
    final double listHeight = math.min(
      MediaQuery.sizeOf(context).height * 0.5,
      _rowHeight * options.length,
    );
    final double offset = math.max(
      0,
      math.min(
        at * _rowHeight - listHeight / 2 + _rowHeight / 2,
        _rowHeight * options.length - listHeight,
      ),
    );
    final ({double? value})? picked = await showOptexSheet<({double? value})>(
      context,
      title: title,
      scrollable: false,
      child: SizedBox(
        height: listHeight,
        child: ListView.builder(
          controller: ScrollController(initialScrollOffset: offset),
          itemExtent: _rowHeight,
          itemCount: options.length,
          itemBuilder: (BuildContext context, int i) {
            final double? option = options[i];
            final bool selected = option == value;
            return ListTile(
              key: ValueKey<String>('option-${format(option)}'),
              dense: true,
              title: Text(
                option == null ? noneLabel! : format(option),
                style: TextStyle(
                  fontWeight: selected ? FontWeight.w700 : FontWeight.w400,
                  fontFeatures: const <FontFeature>[
                    FontFeature.tabularFigures(),
                  ],
                ),
              ),
              trailing: selected
                  ? Icon(
                      AppIcons.check,
                      color: Theme.of(context).colorScheme.primary,
                    )
                  : null,
              onTap: () => Navigator.of(context).pop((value: option)),
            );
          },
        ),
      ),
    );
    if (picked != null) onChanged(picked.value);
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final String shown = value == null
        ? (noneLabel ?? 'Select')
        : format(value);
    final bool empty = value == null;
    return Semantics(
      button: true,
      label: '$title, $shown',
      excludeSemantics: true,
      onTap: () => _open(context),
      child: InkWell(
        borderRadius: BorderRadius.circular(AppRadius.sm),
        onTap: () => _open(context),
        child: Container(
          constraints: const BoxConstraints(minHeight: _rowHeight),
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(AppRadius.sm),
            border: Border.all(color: theme.dividerColor),
          ),
          child: Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  shown,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodyMedium?.copyWith(
                    fontWeight: empty ? FontWeight.w400 : FontWeight.w700,
                    color: empty
                        ? theme.colorScheme.onSurfaceVariant
                        : theme.colorScheme.onSurface,
                    fontFeatures: const <FontFeature>[
                      FontFeature.tabularFigures(),
                    ],
                  ),
                ),
              ),
              Icon(
                AppIcons.chevronDown,
                size: 16,
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Axis in whole degrees, 0–180.
class _AxisField extends StatelessWidget {
  const _AxisField({super.key, required this.controller, required this.label});

  final TextEditingController controller;
  final String label;

  @override
  Widget build(BuildContext context) => Semantics(
    label: label,
    child: TextField(
      controller: controller,
      keyboardType: TextInputType.number,
      textAlign: TextAlign.center,
      inputFormatters: <TextInputFormatter>[
        FilteringTextInputFormatter.digitsOnly,
        LengthLimitingTextInputFormatter(3),
      ],
      decoration: InputDecoration(
        isDense: true,
        hintText: '0–180',
        suffixText: '°',
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(AppRadius.sm),
        ),
      ),
    ),
  );
}

class _Problems extends StatelessWidget {
  const _Problems({required this.problems});

  final List<String> problems;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.all(AppSpacing.sm),
        decoration: BoxDecoration(
          color: scheme.errorContainer,
          borderRadius: BorderRadius.circular(AppRadius.md),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Icon(AppIcons.warning, size: 18, color: scheme.onErrorContainer),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  for (final String p in problems)
                    Text(
                      p,
                      style: Theme.of(context).textTheme.bodySmall
                          ?.copyWith(color: scheme.onErrorContainer),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
