import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/providers.dart';
import '../../core/router/routes.dart';

/// Lets a tap that needs an account carry on once there is one.
///
/// True straight away for a signed-in customer. Otherwise opens the login page
/// over this one and answers when it closes: true if they signed in (or
/// created an account), so the caller can finish what was tapped; false if
/// they went back.
Future<bool> signInFirst(BuildContext context, WidgetRef ref) async {
  if (ref.read(authControllerProvider).isAuthenticated) return true;
  await context.push<void>(Routes.login);
  return context.mounted && ref.read(authControllerProvider).isAuthenticated;
}
