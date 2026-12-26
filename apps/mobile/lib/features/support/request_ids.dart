import 'dart:math';

final Random _random = Random.secure();

/// A new id for one customer action (`?requestId=`, migration 0110).
String newRequestId() => <String>[
  for (int i = 0; i < 16; i++)
    _random.nextInt(256).toRadixString(16).padLeft(2, '0'),
].join();

/// Makes a repeated request count once.
///
/// When the server did the work but its answer was lost, the customer presses
/// the button again. Every try of the same action goes out under the same id,
/// so the server recognises the second one and answers without doing it again.
///
/// It travels in the address (`/cart/items?requestId=…`) and not in the body:
/// the API refuses body fields it does not know, so an app newer than the
/// server could otherwise add nothing at all.
class RequestIds {
  final Map<String, String> _open = <String, String>{};

  /// Runs [request] under the id of [what], which is kept until an answer says
  /// that it worked. A refusal does not use the id up.
  ///
  /// [what] names the action. Anything that would make it a different one
  /// (another lens, another quantity) must be part of it.
  ///
  /// [isDone] looks for the result in the answer to a repeat. An earlier try
  /// may have worked and been undone since, such as a frame that was ordered or
  /// taken out of the bag on another phone. Then this is a new action.
  Future<T> send<T>(
    String what,
    Future<T> Function(String requestId) request, {
    bool Function(T answer)? isDone,
  }) async {
    final bool again = _open.containsKey(what);
    final T answer = await request(_open.putIfAbsent(what, newRequestId));
    _open.remove(what);
    if (again && isDone != null && !isDone(answer)) return send(what, request);
    return answer;
  }

  /// Forgets every unconfirmed action: the customer has seen what came of
  /// them, so doing the same again means doing it once more.
  void clear() => _open.clear();
}

/// `repeat.inCart`, which the API adds to the answer when the request had been
/// carried out before (migration 0111): whether what it added then is still in
/// the cart. Null when this was not a repeat, or the server does not say.
bool? repeatInCartFromJson(Map<String, dynamic> json) =>
    switch (json['repeat']) {
      {'inCart': final bool inCart} => inCart,
      _ => null,
    };
