import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/network/api_client.dart';
import '../../core/network/api_exception.dart';
import '../../core/providers.dart';
import '../../core/router/routes.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/widgets/app_messenger.dart';
import '../account/ui/widgets/auth_scaffold.dart';
import '../account/ui/widgets/validators.dart';
import '../clinical/data/contact_profile_repository.dart';
import '../clinical/state/clinical_providers.dart';
import '../support/fallback_back.dart';
import '../support/whatsapp.dart';
import '../ui_kit/phosphor.dart';
import '../ui_kit/ui_kit.dart';
import 'legal_links.dart';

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
      final ContactProfile? profile = next.ownValue;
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
    if (!validateForm(_form)) return;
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
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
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
      body: SafeArea(
        child: _sent
            ? _Sent(onDone: () => context.go(Routes.home))
            : Form(
                key: _form,
                child: FormListView(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  children: <Widget>[
                    FadeSlideIn(
                      child: Text(
                        'Questions about an order, your lenses or an eye '
                        'test? We are happy to help.',
                        style: theme.textTheme.bodyLarge?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    const FadeSlideIn(index: 1, child: _QuickContacts()),
                    const SizedBox(height: AppSpacing.lg),
                    const SectionTitle(
                      title: 'Send us a message',
                      subtitle: 'We reply by email.',
                      padding: EdgeInsets.zero,
                    ),
                    const SizedBox(height: AppSpacing.md),
                    if (_error != null) FormErrorBanner(message: _error!),
                    TextFormField(
                      autovalidateMode:
                          AutovalidateMode.onUserInteractionIfError,
                      controller: _name,
                      enabled: !_sending,
                      textCapitalization: TextCapitalization.words,
                      decoration: const InputDecoration(
                        labelText: 'Your name',
                        prefixIcon: Icon(AppIcons.user),
                      ),
                      validator: (String? v) => (v == null || v.trim().isEmpty)
                          ? 'Enter your name'
                          : null,
                    ),
                    const SizedBox(height: AppSpacing.md),
                    TextFormField(
                      autovalidateMode:
                          AutovalidateMode.onUserInteractionIfError,
                      controller: _email,
                      enabled: !_sending,
                      keyboardType: TextInputType.emailAddress,
                      decoration: const InputDecoration(
                        labelText: 'Email',
                        prefixIcon: Icon(PhosphorIconsLight.envelopeSimple),
                      ),
                      validator: Validators.email,
                    ),
                    const SizedBox(height: AppSpacing.md),
                    TextFormField(
                      autovalidateMode:
                          AutovalidateMode.onUserInteractionIfError,
                      controller: _phone,
                      enabled: !_sending,
                      keyboardType: TextInputType.phone,
                      // The phone pad has no Return key: a tap elsewhere
                      // closes it.
                      onTapOutside: (_) =>
                          FocusManager.instance.primaryFocus?.unfocus(),
                      decoration: const InputDecoration(
                        labelText: 'Phone (optional)',
                        prefixIcon: Icon(AppIcons.phone),
                      ),
                      validator: Validators.optionalPhone,
                    ),
                    const SizedBox(height: AppSpacing.md),
                    TextFormField(
                      autovalidateMode:
                          AutovalidateMode.onUserInteractionIfError,
                      controller: _subject,
                      enabled: !_sending,
                      maxLength: 200,
                      decoration: const InputDecoration(
                        labelText: 'Subject (optional)',
                        prefixIcon: Icon(AppIcons.tag),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    TextFormField(
                      autovalidateMode:
                          AutovalidateMode.onUserInteractionIfError,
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
                    BusyButton(
                      key: const Key('contact-send'),
                      label: 'Send message',
                      busyLabel: 'Sending…',
                      icon: PhosphorIconsLight.paperPlaneTilt,
                      busy: _sending,
                      onPressed: _send,
                    ),
                  ],
                ),
              ),
      ),
    );
  }
}

/// WhatsApp (once the shop has set a number), questions and answers, and
/// the branch finder, as three small cards.
class _QuickContacts extends ConsumerWidget {
  const _QuickContacts();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final String? digits = ref.watch(whatsappNumberProvider).value;
    final List<Widget> cards = <Widget>[
      if (digits != null)
        _QuickCard(
          key: const Key('contact-whatsapp'),
          icon: AppIcons.whatsapp,
          label: 'WhatsApp',
          onTap: () => _launch(
            whatsappUri(digits, text: 'Hello Optex, I have a question.'),
          ),
        ),
      _QuickCard(
        icon: PhosphorIconsLight.question,
        label: 'FAQs',
        onTap: () => openWebPage(LegalPage.faq.uri),
      ),
      _QuickCard(
        icon: AppIcons.branches,
        label: 'Visit a branch',
        onTap: () => context.go(Routes.branches),
      ),
    ];

    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          for (int i = 0; i < cards.length; i++) ...<Widget>[
            if (i > 0) const SizedBox(width: AppSpacing.sm),
            Expanded(child: cards[i]),
          ],
        ],
      ),
    );
  }

  Future<void> _launch(Uri uri) async {
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {
      // Fall through to the message below.
    }
    showAppMessage("Couldn't open WhatsApp.", isError: true);
  }
}

class _QuickCard extends StatelessWidget {
  const _QuickCard({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return PressScale(
      child: Material(
        color: theme.colorScheme.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.md),
          side: BorderSide(color: theme.dividerColor),
        ),
        clipBehavior: Clip.antiAlias,
        child: ButtonInk(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(
              vertical: AppSpacing.md,
              horizontal: AppSpacing.xs,
            ),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: <Widget>[
                Icon(icon, size: 26, color: theme.colorScheme.primary),
                const SizedBox(height: AppSpacing.sm),
                Text(
                  label,
                  textAlign: TextAlign.center,
                  maxLines: 2,
                  style: theme.textTheme.labelMedium?.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Sent extends StatelessWidget {
  const _Sent({required this.onDone});

  final VoidCallback onDone;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: FadeSlideIn(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Container(
                width: 88,
                height: 88,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: AppColors.success.tone(context).withValues(alpha: 0.1),
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  PhosphorIconsLight.envelopeOpen,
                  size: 44,
                  color: AppColors.success.tone(context),
                ),
              ),
              const SizedBox(height: AppSpacing.lg),
              Text(
                'Message sent',
                style: theme.textTheme.titleLarge?.copyWith(
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              Text(
                "Thanks — we'll reply by email as soon as we can.",
                textAlign: TextAlign.center,
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: AppSpacing.lg),
              OutlinedButton(
                onPressed: onDone,
                child: const Text('Back to home'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
