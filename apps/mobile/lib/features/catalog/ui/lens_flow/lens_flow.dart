import 'package:flutter/material.dart';

import '../../domain/lens_option.dart';
import '../../domain/product.dart';
import '../widgets/lens_picker.dart';

/// Opens the lens chooser for [product] full screen and resolves to the
/// customer's choice, or null if they leave without one.
///
/// This is the one entry point the product page and the bag use. The
/// screen behind it is being rebuilt as a three-step flow (power type, lens,
/// power); until then it hosts the existing [LensPicker].
Future<LensChoice?> showLensFlow(
  BuildContext context, {
  required Product product,
  LensChoice? initial,
}) => Navigator.of(context).push<LensChoice>(
  MaterialPageRoute<LensChoice>(
    fullscreenDialog: true,
    builder: (BuildContext context) =>
        _InterimLensPage(product: product, initial: initial),
  ),
);

class _InterimLensPage extends StatefulWidget {
  const _InterimLensPage({required this.product, this.initial});

  final Product product;
  final LensChoice? initial;

  @override
  State<_InterimLensPage> createState() => _InterimLensPageState();
}

class _InterimLensPageState extends State<_InterimLensPage> {
  late LensChoice? _choice = widget.initial;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Choose lenses')),
    body: ListView(
      padding: const EdgeInsets.all(16),
      children: <Widget>[
        LensPicker(
          choice: _choice,
          onChanged: (LensChoice? c) => setState(() => _choice = c),
          framePriceKes: widget.product.priceKes,
        ),
      ],
    ),
    bottomNavigationBar: SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: FilledButton(
          onPressed: () => Navigator.of(context).pop(_choice),
          child: const Text('Done'),
        ),
      ),
    ),
  );
}
