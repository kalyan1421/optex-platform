import 'package:flutter/material.dart';

/// A scrolling page that holds a form.
///
/// A plain [ListView] throws away the parts that are scrolled well out of
/// sight, together with what was typed in them, and a [Form] does not check
/// fields that no longer exist. At checkout that meant "Place order" did
/// nothing useful once the customer had scrolled down to the summary. Here
/// everything is one child, so it all stays for as long as the page does.
class FormListView extends StatelessWidget {
  const FormListView({
    super.key,
    required this.children,
    this.controller,
    this.padding,
    this.keyboardDismissBehavior = ScrollViewKeyboardDismissBehavior.manual,
  });

  final List<Widget> children;
  final ScrollController? controller;
  final EdgeInsetsGeometry? padding;
  final ScrollViewKeyboardDismissBehavior keyboardDismissBehavior;

  @override
  Widget build(BuildContext context) => ListView(
    controller: controller,
    padding: padding,
    keyboardDismissBehavior: keyboardDismissBehavior,
    children: <Widget>[
      // A list keeps its rows apart for a screen reader; a column does not.
      // Without this every loose line of text on the page was read out as one
      // block, together with a lone tappable row: the profile page was a
      // single button, "Delete account" included. Set here, never by wrapping
      // each row: rows that are all one kind of widget lose their state when
      // an error message appears above them.
      Semantics(
        container: true,
        explicitChildNodes: true,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: children,
        ),
      ),
    ],
  );
}

/// Checks a form and, when something is wrong, scrolls to the first field
/// that needs attention: marking it in red helps nobody when it is off screen.
bool validateForm(GlobalKey<FormState> form) {
  final FormState? state = form.currentState;
  if (state == null) return false;
  final Set<FormFieldState<Object?>> wrong = state.validateGranularly();
  if (wrong.isEmpty) return true;

  final List<BuildContext> fields = <BuildContext>[
    for (final FormFieldState<Object?> f in wrong)
      if (f.mounted) f.context,
  ];
  double top(BuildContext c) =>
      (c.findRenderObject()! as RenderBox).localToGlobal(Offset.zero).dy;
  fields.sort((BuildContext a, BuildContext b) => top(a).compareTo(top(b)));
  if (fields.isNotEmpty) showOnPage(fields.first);
  return false;
}

/// Scrolls so that [context]'s widget is in view, near the top unless
/// [alignment] says otherwise (0 is the top, 1 the bottom).
void showOnPage(BuildContext context, {double alignment = 0.15}) {
  final bool still = MediaQuery.disableAnimationsOf(context);
  Scrollable.ensureVisible(
    context,
    alignment: alignment,
    duration: still ? Duration.zero : const Duration(milliseconds: 250),
    curve: Curves.easeOut,
  );
}
