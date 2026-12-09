import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/network/api_client.dart';
import '../../core/network/api_exception.dart';
import '../../core/providers.dart';
import '../../core/theme/app_spacing.dart';
import '../account/ui/widgets/validators.dart';
import '../clinical/data/contact_profile_repository.dart';
import '../clinical/state/clinical_providers.dart';
import '../support/whatsapp.dart';
import '../support/fallback_back.dart';
import '../../core/router/routes.dart';

/// `POST /contact` (public, 5/hour per caller). Forwards to the shop's inbox.
class ContactRepository {
  const ContactRepository(this._api);

  final ApiClient _api;

  Future<void> send({
    required String name,
    required String email,
    required String message,
    String? phone,
    String? subject,
  }) => _api.post<dynamic>(
    '/contact',
    auth: false,
    body: <String, dynamic>{
      'name': name.trim(),
      'email': email.trim(),
      'message': message.trim(),
      if (phone != null && phone.trim().isNotEmpty) 'phone': phone.trim(),
      if (subject != null && subject.trim().isNotEmpty)
        'subject': subject.trim(),
    },
  );
}

final Provider<ContactRepository> contactRepositoryProvider =
    Provider<ContactRepository>(
      (Ref ref) => ContactRepository(ref.watch(apiClientProvider)),
    );

class ContactScreen extends ConsumerStatefulWidget {
  const ContactScreen({super.key});

  @override
  ConsumerState<ContactScreen> createState() => _ContactScreenState();
}

class _ContactScreenState extends ConsumerState<ContactScreen> {
  final GlobalKey<FormState> _form = GlobalKey<FormState>();
  late final TextEditingController _name;
  late final TextEditingController _email;
  final TextEditingController _phone = TextEditingController();
  final TextEditingController _subject = TextEditingController();
  final TextEditingController _message = TextEditingController();
  bool _sending = false;
  bool _sent = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final AuthState auth = ref.read(authControllerProvider);
    _name = TextEditingController(text: auth.user?.fullName ?? '');
    _email = TextEditingController(text: auth.user?.email ?? '');
    // The session user often carries no name (a restored session returns the
    // slim auth view), so fill blanks from the profile, the same source the
    // booking wizard uses. `fireImmediately` delivers an already-cached
    // profile; a field the customer has typed in is never overwritten.
    ref.listenManual<AsyncValue<ContactProfile>>(contactProfileProvider, (
      AsyncValue<ContactProfile>? _,
      AsyncValue<ContactProfile> next,
    ) {
      final ContactProfile? profile = next.value;
      if (profile == null) return;
      void fill(TextEditingController c, String? value) {
        if (c.text.trim().isEmpty && value != null && value.isNotEmpty) {
          c.text = value;
        }
      }

      fill(_name, profile.fullName);
      fill(_email, profile.email);
      fill(_phone, profile.phone);
    }, fireImmediately: true);
  }

  @override
  void dispose() {
    for (final TextEditingController c in <TextEditingController>[
      _name,
      _email,
      _phone,
      _subject,
      _message,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _send() async {
    if (!(_form.currentState?.validate() ?? false)) return;
    setState(() {
      _sending = true;
      _error = null;
    });
    try {
      await ref
          .read(contactRepositoryProvider)
          .send(
            name: _name.text,
            email: _email.text,
            phone: _phone.text,
            subject: _subject.text,
            message: _message.text,
          );
      if (mounted) setState(() => _sent = true);
    } on ApiException catch (e) {
      if (mounted) {
        setState(
          () => _error = e.statusCode == 429
              ? 'You have sent several messages recently. Please try again '
                    'in an hour, or call your nearest branch.'
              : e.message,
        );
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.home),
        title: const Text('Contact us'),
      ),
      body: _sent
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(AppSpacing.lg),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Icon(
                      Icons.mark_email_read_outlined,
                      size: 56,
                      color: theme.colorScheme.primary,
                    ),
                    const SizedBox(height: AppSpacing.md),
                    Text('Message sent', style: theme.textTheme.titleLarge),
                    const SizedBox(height: AppSpacing.sm),
                    const Text(
                      "Thanks — we'll reply by email as soon as we can.",
                      textAlign: TextAlign.center,
                    ),
                  ],
                ),
              ),
            )
          : Form(
              key: _form,
              child: ListView(
                padding: const EdgeInsets.all(AppSpacing.md),
                children: <Widget>[
                  // SPEC-12 F: hidden unless the shop's WhatsApp number is set.
                  const WhatsAppButton(),
                  const SizedBox(height: AppSpacing.md),
                  if (_error != null) ...<Widget>[
                    Text(
                      _error!,
                      style: theme.textTheme.bodyMedium?.copyWith(
                        color: theme.colorScheme.error,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                  ],
                  TextFormField(
                    controller: _name,
                    enabled: !_sending,
                    textCapitalization: TextCapitalization.words,
                    decoration: const InputDecoration(labelText: 'Your name'),
                    validator: (String? v) => (v == null || v.trim().isEmpty)
                        ? 'Enter your name'
                        : null,
                  ),
                  const SizedBox(height: AppSpacing.md),
                  TextFormField(
                    controller: _email,
                    enabled: !_sending,
                    keyboardType: TextInputType.emailAddress,
                    decoration: const InputDecoration(labelText: 'Email'),
                    validator: Validators.email,
                  ),
                  const SizedBox(height: AppSpacing.md),
                  TextFormField(
                    controller: _phone,
                    enabled: !_sending,
                    keyboardType: TextInputType.phone,
                    // The phone pad has no Return key: a tap elsewhere closes it.
                    onTapOutside: (_) =>
                        FocusManager.instance.primaryFocus?.unfocus(),
                    decoration: const InputDecoration(
                      labelText: 'Phone (optional)',
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  TextFormField(
                    controller: _subject,
                    enabled: !_sending,
                    maxLength: 200,
                    decoration: const InputDecoration(
                      labelText: 'Subject (optional)',
                    ),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  TextFormField(
                    controller: _message,
                    enabled: !_sending,
                    minLines: 4,
                    maxLines: 8,
                    maxLength: 5000,
                    decoration: const InputDecoration(
                      labelText: 'How can we help?',
                      alignLabelWithHint: true,
                    ),
                    validator: (String? v) => (v == null || v.trim().isEmpty)
                        ? 'Write a message'
                        : null,
                  ),
                  const SizedBox(height: AppSpacing.md),
                  FilledButton(
                    onPressed: _sending ? null : _send,
                    child: _sending
                        ? const SizedBox(
                            height: 20,
                            width: 20,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Text('Send message'),
                  ),
                ],
              ),
            ),
    );
  }
}
