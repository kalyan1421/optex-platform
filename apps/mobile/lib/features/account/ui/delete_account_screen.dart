import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../legal/legal_links.dart';
import '../state/account_deletion.dart';
import '../../support/fallback_back.dart';

/// Account deletion (App Store 5.1.1(v), Google Play account-deletion policy).
///
/// Reached from Account → Profile → Delete account. States plainly what is
/// deleted and what the law makes us keep, asks for a typed confirmation, then
/// calls `POST /me/delete`. On success the customer is signed out and the
/// device is wiped; the router's redirect takes them off this protected route.
class DeleteAccountScreen extends ConsumerStatefulWidget {
  const DeleteAccountScreen({super.key});

  @override
  ConsumerState<DeleteAccountScreen> createState() =>
      _DeleteAccountScreenState();
}

class _DeleteAccountScreenState extends ConsumerState<DeleteAccountScreen> {
  final TextEditingController _confirm = TextEditingController();

  @override
  void dispose() {
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _delete() async {
    final bool ok = await ref.read(accountDeletionProvider.notifier).delete();
    if (!ok || !mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Your account has been deleted.')),
    );
    context.go(Routes.home);
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final AccountDeletionState state = ref.watch(accountDeletionProvider);
    final bool confirmed = isDeleteConfirmation(_confirm.text);

    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.account),
        title: const Text('Delete account'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(AppSpacing.md),
        children: <Widget>[
          Text(
            'This permanently deletes your Optex account.',
            style: theme.textTheme.titleMedium,
          ),
          const SizedBox(height: AppSpacing.md),
          const _Bullets(
            title: 'Deleted straight away',
            items: <String>[
              'Your name, email address and phone number',
              'Saved delivery addresses',
              'Your cart and wishlist',
              'Uploaded prescriptions and eye-test records that are not part '
                  'of an order',
              'Notifications and this device\'s push registration',
              'Your sign-in — you will not be able to log in again',
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          const _Bullets(
            title: 'Kept, without your personal details',
            items: <String>[
              'Past orders and payment records, because tax law requires us to '
                  'keep sales records. They are detached from your name and '
                  'contact details.',
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          Text(
            'You cannot delete your account while an order is still being '
            'paid for, prepared or delivered.',
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.outline,
            ),
          ),
          const SizedBox(height: AppSpacing.lg),
          if (state.message != null) ...<Widget>[
            Container(
              key: const Key('delete-account-error'),
              padding: const EdgeInsets.all(AppSpacing.md),
              decoration: BoxDecoration(
                color: theme.colorScheme.errorContainer,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Text(
                state.message!,
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onErrorContainer,
                ),
              ),
            ),
            if (state.phase == AccountDeletionPhase.blockedByOpenOrders)
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  onPressed: () => context.push(Routes.orders),
                  child: const Text('View my orders'),
                ),
              ),
            const SizedBox(height: AppSpacing.md),
          ],
          TextField(
            key: const Key('delete-account-confirm'),
            controller: _confirm,
            enabled: !state.busy,
            autocorrect: false,
            enableSuggestions: false,
            textCapitalization: TextCapitalization.characters,
            decoration: const InputDecoration(
              labelText: 'Type $kDeleteConfirmationWord to confirm',
              prefixIcon: Icon(Icons.warning_amber_rounded),
            ),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: AppSpacing.md),
          FilledButton(
            key: const Key('delete-account-submit'),
            style: FilledButton.styleFrom(
              backgroundColor: theme.colorScheme.error,
              foregroundColor: theme.colorScheme.onError,
            ),
            onPressed: confirmed && !state.busy ? _delete : null,
            child: state.busy
                ? SizedBox(
                    height: 20,
                    width: 20,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: theme.colorScheme.onError,
                    ),
                  )
                : const Text('Permanently delete my account'),
          ),
          const SizedBox(height: AppSpacing.md),
          TextButton(
            onPressed: () => openWebPage(LegalPage.accountDeletion.uri),
            child: const Text('Read how account deletion works (web)'),
          ),
        ],
      ),
    );
  }
}

class _Bullets extends StatelessWidget {
  const _Bullets({required this.title, required this.items});

  final String title;
  final List<String> items;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(title, style: theme.textTheme.titleSmall),
        const SizedBox(height: AppSpacing.xs),
        for (final String item in items)
          Padding(
            padding: const EdgeInsets.only(bottom: AppSpacing.xs),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                const Text('•  '),
                Expanded(child: Text(item, style: theme.textTheme.bodyMedium)),
              ],
            ),
          ),
      ],
    );
  }
}
