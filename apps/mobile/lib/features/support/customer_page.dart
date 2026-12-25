import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/providers.dart';

/// Wraps a page of one customer's own data that sits inside a tab. Blank once
/// that customer has signed out.
///
/// A tab keeps the page left open in it. `AppShell` opens the tab on its front
/// page for the next customer, but the old page can still be seen sliding away.
class CustomerPage extends StatefulWidget {
  const CustomerPage({super.key, required this.child, this.isTabRoot = false});

  final Widget child;

  /// The tab's front page, which the next customer uses too: starts afresh
  /// instead of going blank.
  final bool isTabRoot;

  @override
  State<CustomerPage> createState() => _CustomerPageState();
}

class _CustomerPageState extends State<CustomerPage> {
  late final ProviderSubscription<int> _changes;
  late final int _openedIn;
  late int _now;

  @override
  void initState() {
    super.initState();
    // Straight from the container: a `WidgetRef` is paused while the tab is
    // hidden, and the tab would show the old page for a moment when tapped.
    _changes = ProviderScope.containerOf(context, listen: false).listen<int>(
      customerChangesProvider,
      (int? _, int next) => setState(() => _now = next),
    );
    _openedIn = _now = _changes.read();
  }

  @override
  void dispose() {
    _changes.close();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.isTabRoot) {
      return KeyedSubtree(key: ValueKey<int>(_now), child: widget.child);
    }
    return _now == _openedIn ? widget.child : const Scaffold();
  }
}
