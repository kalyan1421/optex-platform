import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../../support/fallback_back.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/profile.dart';
import '../state/account_providers.dart';
import 'widgets/auth_scaffold.dart';
import 'widgets/validators.dart';

/// View and edit `GET`/`PATCH /me`.
///
/// Email is displayed but not editable: `UpdateMeDto` accepts `full_name` and
/// `phone` only, and the address on the account is the auth identity — moving
/// it is a Supabase Auth operation the API does not expose.
class ProfileScreen extends ConsumerWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<MeProfile> profile = ref.watch(profileProvider);

    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.account),
        title: const Text('Your details'),
      ),
      body: profile.when(
        loading: () => const _ProfileSkeleton(),
        error: (Object error, StackTrace _) => AppErrorView(
          error: error,
          onRetry: () => ref.read(profileProvider.notifier).refresh(),
        ),
        data: (MeProfile value) => _ProfileForm(profile: value),
      ),
    );
  }
}

class _ProfileForm extends ConsumerStatefulWidget {
  const _ProfileForm({required this.profile});

  final MeProfile profile;

  @override
  ConsumerState<_ProfileForm> createState() => _ProfileFormState();
}

class _ProfileFormState extends ConsumerState<_ProfileForm> {
  final GlobalKey<FormState> _formKey = GlobalKey<FormState>();
  late final TextEditingController _name = TextEditingController(
    text: widget.profile.fullName ?? '',
  );
  late final TextEditingController _phone = TextEditingController(
    text: widget.profile.phone ?? '',
  );

  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    super.dispose();
  }

  bool get _dirty =>
      _name.text.trim() != (widget.profile.fullName ?? '').trim() ||
      _typedPhone != (widget.profile.phone ?? '').trim();

  /// Spaces are allowed while typing ("0712 345 678" is how people write it)
  /// but `UpdateMeDto`'s regex has no room for them, so they come out here.
  String get _typedPhone => _phone.text.replaceAll(' ', '');

  Future<void> _save() async {
    if (_saving) return;
    if (!validateForm(_formKey)) return;

    FocusScope.of(context).unfocus();
    setState(() {
      _saving = true;
      _error = null;
    });

    final String phone = _typedPhone;
    try {
      await ref
          .read(profileProvider.notifier)
          .save(
            fullName: _name.text.trim(),
            phone: phone.isEmpty ? null : phone,
            // An emptied field is an explicit "remove my number", which the
            // service only performs when the key is present and null.
            clearPhone:
                phone.isEmpty && (widget.profile.phone ?? '').isNotEmpty,
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Profile updated')));
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);

    return FormListView(
      padding: EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.xl + sheetBottomInset(context),
      ),
      children: <Widget>[
        FadeSlideIn(child: _Identity(profile: widget.profile)),
        const SizedBox(height: AppSpacing.lg),
        if (_error != null) FormErrorBanner(message: _error!),
        if (!widget.profile.hasProfile)
          Container(
            margin: const EdgeInsets.only(bottom: AppSpacing.md),
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: BoxDecoration(
              color: theme.colorScheme.primary.withValues(alpha: 0.06),
              borderRadius: BorderRadius.circular(AppRadius.md),
              border: Border.all(
                color: theme.colorScheme.primary.withValues(alpha: 0.2),
              ),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Icon(AppIcons.info, size: 20, color: theme.colorScheme.primary),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Text(
                    'Finish setting up your profile so we can reach you about '
                    'orders and appointments.',
                    style: theme.textTheme.bodySmall,
                  ),
                ),
              ],
            ),
          ),
        _ReadOnlyField(
          label: 'Email',
          value: widget.profile.email ?? 'Not set',
          helper: 'Your email is your sign-in and cannot be changed here.',
        ),
        const SizedBox(height: AppSpacing.md),
        Form(
          key: _formKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              TextFormField(
                autovalidateMode: AutovalidateMode.onUserInteractionIfError,
                controller: _name,
                textCapitalization: TextCapitalization.words,
                textInputAction: TextInputAction.next,
                enabled: !_saving,
                autofillHints: const <String>[AutofillHints.name],
                decoration: const InputDecoration(
                  labelText: 'Full name',
                  prefixIcon: Icon(AppIcons.user),
                ),
                validator: Validators.fullName,
                onChanged: (_) => setState(() {}),
              ),
              const SizedBox(height: AppSpacing.md),
              TextFormField(
                autovalidateMode: AutovalidateMode.onUserInteractionIfError,
                controller: _phone,
                keyboardType: TextInputType.phone,
                textInputAction: TextInputAction.done,
                enabled: !_saving,
                autofillHints: const <String>[AutofillHints.telephoneNumber],
                inputFormatters: <TextInputFormatter>[
                  FilteringTextInputFormatter.allow(RegExp(r'[0-9+ ]')),
                  LengthLimitingTextInputFormatter(16),
                ],
                decoration: const InputDecoration(
                  labelText: 'Phone (optional)',
                  hintText: '0712345678',
                  helperText:
                      'Kenyan mobile number. Used for delivery and '
                      'appointment reminders.',
                  helperMaxLines: 4,
                  prefixIcon: Icon(AppIcons.phone),
                ),
                validator: Validators.optionalKenyanPhone,
                onChanged: (_) => setState(() {}),
                onFieldSubmitted: (_) => _save(),
              ),
              const SizedBox(height: AppSpacing.lg),
              BusyButton(
                label: 'Save changes',
                busyLabel: 'Saving…',
                busy: _saving,
                onPressed: _dirty ? _save : null,
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.xl),
        const Divider(height: 1),
        const SizedBox(height: AppSpacing.sm),
        // Store review notes point here: Account -> Profile -> Delete account.
        ListTile(
          key: const Key('profile-delete-account'),
          contentPadding: EdgeInsets.zero,
          leading: Icon(AppIcons.trash, color: theme.colorScheme.error),
          title: Text(
            'Delete account',
            style: theme.textTheme.bodyLarge?.copyWith(
              color: theme.colorScheme.error,
            ),
          ),
          subtitle: const Text(
            'Permanently remove your account and personal data',
          ),
          trailing: const Icon(AppIcons.chevronRight, size: 18),
          onTap: _saving ? null : () => context.push(Routes.deleteAccount),
        ),
      ],
    );
  }
}

class _ReadOnlyField extends StatelessWidget {
  const _ReadOnlyField({required this.label, required this.value, this.helper});

  final String label;
  final String value;
  final String? helper;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return InputDecorator(
      decoration: InputDecoration(
        labelText: label,
        helperText: helper,
        helperMaxLines: 4,
        // The field cannot be changed, but it is there to be read: the faint
        // "disabled" grey was hard to make out.
        helperStyle: theme.textTheme.bodySmall?.copyWith(
          color: theme.colorScheme.onSurfaceVariant,
        ),
        prefixIcon: const Icon(PhosphorIconsLight.envelopeSimple),
        enabled: false,
      ),
      child: Text(
        value,
        style: theme.textTheme.bodyLarge?.copyWith(
          color: theme.colorScheme.onSurfaceVariant,
        ),
      ),
    );
  }
}

/// Initials and the name as it stands, above the form.
class _Identity extends StatelessWidget {
  const _Identity({required this.profile});

  final MeProfile profile;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Row(
      children: <Widget>[
        CircleAvatar(
          radius: 32,
          backgroundColor: theme.colorScheme.primary,
          child: Text(
            profile.initials,
            style: theme.textTheme.titleLarge?.copyWith(
              color: theme.colorScheme.onPrimary,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
        const SizedBox(width: AppSpacing.md),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Text(
                profile.displayName,
                style: theme.textTheme.titleLarge?.copyWith(
                  fontWeight: FontWeight.w800,
                ),
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
              Text(
                'How we reach you about orders and visits',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _ProfileSkeleton extends StatelessWidget {
  const _ProfileSkeleton();

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Loading your details',
      liveRegion: true,
      child: const Shimmer(
        child: Padding(
          padding: EdgeInsets.all(AppSpacing.md),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Row(
                children: <Widget>[
                  ShimmerBox(width: 64, height: 64, radius: AppRadius.pill),
                  SizedBox(width: AppSpacing.md),
                  Expanded(child: ShimmerBox(height: 18)),
                  SizedBox(width: AppSpacing.xxl),
                ],
              ),
              SizedBox(height: AppSpacing.lg),
              ShimmerBox(height: 56, radius: AppRadius.md),
              SizedBox(height: AppSpacing.md),
              ShimmerBox(height: 56, radius: AppRadius.md),
              SizedBox(height: AppSpacing.md),
              ShimmerBox(height: 56, radius: AppRadius.md),
            ],
          ),
        ),
      ),
    );
  }
}
