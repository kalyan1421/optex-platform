import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'network/api_exception.dart';
import 'providers.dart';

/// Reloading a page without losing it.
///
/// A reload that fails used to replace a page full of orders with an error,
/// and "Try again" on an error page showed the same error, unmoving, until the
/// answer came. The rule now, for every page: something on screen stays there,
/// and nothing on screen turns into the loading view while it is asked again.
mixin KeepsContent<T> on AsyncNotifier<T> {
  /// Loads again with [load].
  ///
  /// Never throws. Returns the failure when there was one and the old content
  /// was kept, so the page can say so; see [pullToRefresh].
  Future<Object?> reload(Future<T> Function() load) async {
    final String? customer = ref.read(customerIdProvider);
    bool current() => ref.mounted && ref.read(customerIdProvider) == customer;

    if (state.ownValue == null) state = AsyncValue<T>.loading();
    try {
      final T next = await load();
      // An answer for the last customer must not land on the next one's page.
      if (current()) state = AsyncValue<T>.data(next);
      return null;
    } catch (error, stack) {
      if (!current()) return null;
      // A session that ended is not a bad connection: ask to sign in.
      final bool signedOut = error is ApiException && error.isUnauthorized;
      if (state.ownValue == null || signedOut) {
        state = AsyncValue<T>.error(error, stack);
        return null;
      }
      return error;
    }
  }
}

/// `onRefresh` for a page: runs [reload], and says so when it failed.
///
/// [reload] may throw, or return the failure as [KeepsContent.reload] does.
Future<void> pullToRefresh(
  BuildContext context,
  Future<Object?> Function() reload,
) async {
  final ScaffoldMessengerState? messenger = ScaffoldMessenger.maybeOf(context);
  Object? failure;
  try {
    final Object? result = await reload();
    if (result is Exception || result is Error) failure = result;
  } catch (error, stack) {
    failure = ApiException.from(error, stack);
  }
  // The page itself asks a signed-out customer to sign in.
  if (failure == null || (failure is ApiException && failure.isUnauthorized)) {
    return;
  }
  messenger
    ?..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        content: Text(
          failure is ApiException && failure.isNetwork
              ? 'No connection. This page may be out of date.'
              : 'We could not refresh this page. It may be out of date.',
        ),
      ),
    );
}

/// The same rule for a page fed by a plain `FutureProvider`, which cannot hold
/// on to its own content: Riverpod drops to an error when a refresh fails.
///
/// Remembers what [value] last held, for this customer and this [subject]
/// only, and hands it to [builder] through a failed refresh. `data` set: show
/// it. `error` set: show the error. Neither: still loading.
class KeptContent<T extends Object> extends ConsumerStatefulWidget {
  const KeptContent({
    super.key,
    required this.value,
    required this.builder,
    this.subject,
  });

  final AsyncValue<T> value;

  /// What the page is about (an order id), when it can change under it.
  final Object? subject;
  final Widget Function(BuildContext context, T? data, Object? error) builder;

  @override
  ConsumerState<KeptContent<T>> createState() => _KeptContentState<T>();
}

class _KeptContentState<T extends Object>
    extends ConsumerState<KeptContent<T>> {
  T? _last;
  (String?, Object?)? _of;

  @override
  Widget build(BuildContext context) {
    final (String?, Object?) of = (
      ref.watch(customerIdProvider),
      widget.subject,
    );
    if (_of != of) {
      _of = of;
      _last = null;
    }
    final AsyncValue<T> value = widget.value;
    final Object? error = value.ownError;
    final T? now = value.ownValue;
    if (now != null) _last = now;
    // Loading for somebody else, or signed out: nothing of it may stay.
    if (value.isReloading || (error is ApiException && error.isUnauthorized)) {
      _last = null;
    }
    return widget.builder(
      context,
      _last,
      _last == null && !value.isLoading ? error : null,
    );
  }
}
