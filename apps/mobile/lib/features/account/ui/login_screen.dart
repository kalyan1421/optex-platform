import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/auth/auth_models.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/app_messenger.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import 'widgets/auth_scaffold.dart';
import 'widgets/social_auth_buttons.dart';
import 'widgets/validators.dart';

/// Email/password sign-in, plus the social providers.
///
/// Navigation on success is deliberately absent: `app_router.dart` watches
/// [AuthState], closes the sign-in pages and sends the customer back to where
/// they were, or on to `?from=` (the page they were trying to reach). Pushing a
/// route from here as well would race it.
class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key, this.from});

  /// The location the router wants to return to after sign-in, already
  /// percent-encoded. Passed straight through to the signup screen so a
  /// detour via "create an account" does not lose the original intent.
  final String? from;

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final GlobalKey<FormState> _formKey = GlobalKey<FormState>();
  final TextEditingController _email = TextEditingController();
  final TextEditingController _password = TextEditingController();
  final FocusNode _passwordFocus = FocusNode();

  bool _obscure = true;
  bool _submitting = false;
  bool _socialBusy = false;
  String? _error;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    _passwordFocus.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_submitting || _socialBusy) return;
    if (!validateForm(_formKey)) return;

    FocusScope.of(context).unfocus();
    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      final AuthResult result = await ref
          .read(authControllerProvider.notifier)
          .login(_email.text.trim(), _password.text);
      if (result.session == null) {
        // Accepted, but no session came back: the address is not confirmed.
        if (mounted) {
          setState(
            () => _error =
                'Open the confirmation link we emailed you, then sign in '
                'again.',
          );
        }
        return;
      }
      // No navigation here: the router closes this page (leaveAuthScreens).
      showAppMessage(signedInMessage(result.user));
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      if (mounted) {
        setState(
          () => _error = e.message.contains('Invalid login credentials')
              ? 'That email and password do not match. Check both and try '
                    'again, or reset your password.'
              : e.message,
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  void _goToSignup() {
    final String? from = widget.from;
    context.push(
      from == null || from.isEmpty
          ? Routes.signup
          // `from` arrives decoded from the query string; re-encode it so a
          // return route with its own query survives the hop to sign-up.
          : '${Routes.signup}?from=${Uri.encodeComponent(from)}',
    );
  }

  @override
  Widget build(BuildContext context) {
    final bool busy = _submitting || _socialBusy;

    return AuthScaffold(
      title: 'Welcome back',
      subtitle:
          'Sign in to track orders, save prescriptions and book eye tests.',
      children: <Widget>[
        if (_error != null) FormErrorBanner(message: _error!),
        Form(
          key: _formKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              TextFormField(
                autovalidateMode: AutovalidateMode.onUserInteractionIfError,
                controller: _email,
                autofillHints: const <String>[AutofillHints.email],
                keyboardType: TextInputType.emailAddress,
                textInputAction: TextInputAction.next,
                autocorrect: false,
                enabled: !busy,
                decoration: const InputDecoration(
                  labelText: 'Email',
                  hintText: 'you@example.com',
                  prefixIcon: Icon(PhosphorIconsLight.envelopeSimple),
                ),
                validator: Validators.email,
                onFieldSubmitted: (_) => _passwordFocus.requestFocus(),
              ),
              const SizedBox(height: AppSpacing.md),
              TextFormField(
                autovalidateMode: AutovalidateMode.onUserInteractionIfError,
                controller: _password,
                focusNode: _passwordFocus,
                autofillHints: const <String>[AutofillHints.password],
                obscureText: _obscure,
                enabled: !busy,
                textInputAction: TextInputAction.done,
                decoration: InputDecoration(
                  labelText: 'Password',
                  prefixIcon: const Icon(PhosphorIconsLight.lockSimple),
                  suffixIcon: IconButton(
                    onPressed: () => setState(() => _obscure = !_obscure),
                    icon: Icon(
                      _obscure
                          ? PhosphorIconsLight.eye
                          : PhosphorIconsLight.eyeSlash,
                    ),
                    tooltip: _obscure ? 'Show password' : 'Hide password',
                  ),
                ),
                validator: Validators.loginPassword,
                onFieldSubmitted: (_) => _submit(),
              ),
              Align(
                alignment: Alignment.centerRight,
                child: TextButton(
                  // No side padding: the words end where the field above ends.
                  style: TextButton.styleFrom(padding: EdgeInsets.zero),
                  onPressed: busy
                      ? null
                      : () => context.push(Routes.forgotPassword),
                  child: const Text('Forgot password?'),
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              BusyButton(
                label: 'Sign in',
                busyLabel: 'Signing in…',
                busy: _submitting,
                onPressed: busy ? null : _submit,
              ),
            ],
          ),
        ),
        SocialAuthButtons(
          onBusyChanged: (bool value) {
            if (mounted) setState(() => _socialBusy = value);
          },
        ),
        AuthSwitchLine(
          question: 'New to OPTEX?',
          action: 'Create an account',
          onPressed: busy ? null : _goToSignup,
        ),
      ],
    );
  }
}
