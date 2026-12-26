import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/widgets/async_views.dart';

/// Renders an [AsyncValue] through the three core states required by
/// AGENTS.md rule 7 — loading, error with retry, and data.
///
/// Data wins over error when both are present, which happens while a
/// previously-loaded screen is being refreshed: showing the stale order and
/// letting the refresh fail quietly beats replacing a working screen with an
/// error page.
class AsyncView<T> extends StatelessWidget {
  const AsyncView({
    super.key,
    required this.value,
    required this.builder,
    this.onRetry,
    this.loadingLabel,
    this.loading,
  });

  final AsyncValue<T> value;
  final Widget Function(BuildContext context, T data) builder;
  final VoidCallback? onRetry;
  final String? loadingLabel;

  /// The first-load placeholder — a shimmer skeleton shaped like the screen.
  /// Falls back to the core loading view when a screen has none.
  final Widget? loading;

  @override
  Widget build(BuildContext context) {
    final T? data = value.value;
    if (data != null) return builder(context, data);

    // While it is being asked again ("Try again"), the loading view: the same
    // error, unmoving, reads as a button that does nothing.
    final Object? error = value.isLoading ? null : value.error;
    if (error != null) return AppErrorView(error: error, onRetry: onRetry);

    return loading ?? AppLoading(label: loadingLabel);
  }
}
