import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/providers.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/app_messenger.dart';
import '../../../core/widgets/optex_logo.dart';
import '../../engagement/state/notifications_providers.dart';
import '../../legal/legal_links.dart';
import '../../support/fallback_back.dart';
import '../../support/whatsapp.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';
import '../domain/profile.dart';
import '../state/account_providers.dart';
import '../state/app_version.dart';
import '../../support/open_route.dart';
import '../../../core/reloading.dart';

/// Account — `Routes.account`, opened from Home's avatar over the shell.
///
/// A profile card, six shortcuts, then everything personal in plain groups.
/// The destinations belong to other slices, so every one is a `Routes`
/// constant and nothing here imports another slice's screens.
class AccountHubScreen extends ConsumerWidget {
  const AccountHubScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AuthState auth = ref.watch(authControllerProvider);
    final bool signedIn = auth.isAuthenticated;

    final List<Widget> sections = signedIn
        ? <Widget>[
            const _ProfileCard(),
            const _QuickActions(),
            _Group(
              title: 'Your eyes',
              rows: <_Row>[
                _Row(
                  icon: AppIcons.prescription,
                  label: 'My prescriptions',
                  detail: 'Typed in, uploaded or from your eye test',
                  onTap: () => openRoute(context, Routes.prescriptions),
                ),
                _Row(
                  icon: AppIcons.upload,
                  label: 'Add a prescription',
                  detail: 'Upload a photo from another optician',
                  onTap: () => context.push(Routes.prescriptionUpload),
                ),
                _Row(
                  icon: AppIcons.calendar,
                  label: 'Book an eye test',
                  detail: 'Pick a branch and a time that suits you',
                  onTap: () => openRoute(context, Routes.appointmentBooking),
                ),
                _Row(
                  icon: PhosphorIconsLight.clipboardText,
                  label: 'Eye health form',
                  detail: 'Tell us about your eyes before your visit',
                  onTap: () => openRoute(context, Routes.eyeCare),
                ),
              ],
            ),
            _Group(
              title: 'Shopping',
              rows: <_Row>[
                _Row(
                  icon: AppIcons.orders,
                  label: 'Your orders',
                  onTap: () => openRoute(context, Routes.orders),
                ),
                _Row(
                  icon: AppIcons.wishlist,
                  label: 'Wishlist',
                  onTap: () => context.push(Routes.wishlist),
                ),
                _Row(
                  icon: AppIcons.pin,
                  label: 'Delivery addresses',
                  onTap: () => context.push(Routes.addresses),
                ),
              ],
            ),
            const _HelpGroup(),
            _Group(
              title: 'Settings',
              rows: <_Row>[
                _Row(
                  icon: AppIcons.settings,
                  label: 'Notification settings',
                  detail: 'Choose what we tell you about',
                  onTap: () => context.push(Routes.settings),
                ),
              ],
            ),
            const _AboutGroup(),
            const _AccountActions(),
            const _Footer(),
          ]
        : <Widget>[
            const _SignInCard(),
            const _HelpGroup(),
            const _AboutGroup(),
            const _Footer(),
          ];

    return Scaffold(
      appBar: AppBar(
        leading: fallbackBack(context, Routes.home),
        title: const Text('Account'),
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          if (!signedIn) return;
          await pullToRefresh(
            context,
            ref.read(profileProvider.notifier).refresh,
          );
        },
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: EdgeInsets.fromLTRB(
            AppSpacing.md,
            AppSpacing.sm,
            AppSpacing.md,
            AppSpacing.xl + MediaQuery.paddingOf(context).bottom,
          ),
          children: <Widget>[
            for (int i = 0; i < sections.length; i++) ...<Widget>[
              if (i > 0) const SizedBox(height: AppSpacing.lg),
              i < 4 ? FadeSlideIn(index: i, child: sections[i]) : sections[i],
            ],
          ],
        ),
      ),
    );
  }
}

/// Initials, name, and how we reach them, with a way to edit.
class _ProfileCard extends ConsumerWidget {
  const _ProfileCard();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final AsyncValue<MeProfile> profile = ref.watch(profileProvider);
    final AuthState auth = ref.watch(authControllerProvider);

    // The profile is the better source (it reflects an edit made on this
    // device), but the token identity is already in memory, so it carries the
    // card while /me loads rather than leaving it blank.
    final MeProfile? me = profile.ownValue;
    final String name =
        me?.displayName ?? auth.user?.displayName ?? 'Your account';
    final String initials =
        me?.initials ??
        (name.isNotEmpty
            ? String.fromCharCode(name.runes.first).toUpperCase()
            : '?');
    final List<String> contact = <String>[
      if ((me?.email ?? auth.user?.email) != null)
        (me?.email ?? auth.user!.email)!,
      if (me?.phone != null && me!.phone!.trim().isNotEmpty) me.phone!.trim(),
    ];

    return PressScale(
      child: Material(
        color: theme.colorScheme.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.lg),
          side: BorderSide(color: theme.dividerColor),
        ),
        clipBehavior: Clip.antiAlias,
        child: ButtonInk(
          key: const Key('account-profile-card'),
          onTap: () => context.push(Routes.profile),
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child: Row(
              children: <Widget>[
                CircleAvatar(
                  radius: 28,
                  backgroundColor: theme.colorScheme.primary,
                  child: Text(
                    initials,
                    style: theme.textTheme.titleMedium?.copyWith(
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
                        name,
                        style: theme.textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w800,
                        ),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                      for (final String line in contact)
                        Text(
                          line,
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                    ],
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.sm + AppSpacing.xs,
                    vertical: AppSpacing.xs + 2,
                  ),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                    border: Border.all(color: theme.dividerColor),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Icon(
                        AppIcons.edit,
                        size: 14,
                        color: theme.colorScheme.primary,
                      ),
                      const SizedBox(width: AppSpacing.xs),
                      Text(
                        'Edit',
                        style: theme.textTheme.labelMedium?.copyWith(
                          color: theme.colorScheme.primary,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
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

/// Six shortcuts in a 3 × 2 grid.
class _QuickActions extends ConsumerWidget {
  const _QuickActions();

  /// Width the longest label needs at normal text size.
  static const double _tileWidth = 96;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final int unread = ref.watch(unreadCountProvider).ownValue ?? 0;
    final List<_Quick> actions = <_Quick>[
      _Quick(AppIcons.orders, 'Orders', Routes.orders),
      _Quick(AppIcons.wishlist, 'Wishlist', Routes.wishlist),
      _Quick(AppIcons.prescription, 'Prescriptions', Routes.prescriptions),
      _Quick(AppIcons.calendar, 'Appointments', Routes.appointments),
      _Quick(AppIcons.pin, 'Addresses', Routes.addresses),
      _Quick(
        AppIcons.notifications,
        'Notifications',
        Routes.notifications,
        badge: unread,
      ),
    ];

    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints constraints) {
        const double gap = AppSpacing.sm + AppSpacing.xs;
        // Three across, or two when "Prescriptions" and "Notifications" would
        // not fit a third: a small phone, or large text.
        double width = (constraints.maxWidth - gap * 2) / 3;
        if (width < _tileWidth * textGrowth(context)) {
          width = (constraints.maxWidth - gap) / 2;
        }
        return Wrap(
          spacing: gap,
          runSpacing: gap,
          children: <Widget>[
            for (final _Quick a in actions)
              SizedBox(
                width: width,
                child: _QuickTile(action: a),
              ),
          ],
        );
      },
    );
  }
}

class _Quick {
  const _Quick(this.icon, this.label, this.route, {this.badge = 0});

  final IconData icon;
  final String label;
  final String route;
  final int badge;
}

class _QuickTile extends StatelessWidget {
  const _QuickTile({required this.action});

  final _Quick action;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Color primary = theme.colorScheme.primary;
    Widget icon = Icon(action.icon, size: 24, color: primary);
    if (action.badge > 0) {
      icon = Badge.count(
        count: action.badge,
        backgroundColor: theme.colorScheme.secondary,
        textColor: theme.colorScheme.onSecondary,
        child: icon,
      );
    }

    return PressScale(
      child: Material(
        color: theme.colorScheme.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.md),
          side: BorderSide(color: theme.dividerColor),
        ),
        clipBehavior: Clip.antiAlias,
        child: ButtonInk(
          key: Key('account-quick-${action.label.toLowerCase()}'),
          onTap: () => openRoute(context, action.route),
          child: Padding(
            padding: const EdgeInsets.symmetric(
              vertical: AppSpacing.md,
              horizontal: AppSpacing.xs,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Container(
                  width: 44,
                  height: 44,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: primary.withValues(alpha: 0.08),
                    shape: BoxShape.circle,
                  ),
                  child: icon,
                ),
                const SizedBox(height: AppSpacing.sm),
                Text(
                  action.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.center,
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

/// One tappable line in a group card.
class _Row {
  const _Row({
    required this.icon,
    required this.label,
    required this.onTap,
    this.detail,
    this.external = false,
    this.key,
  });

  final IconData icon;
  final String label;
  final String? detail;
  final VoidCallback onTap;

  /// Opens outside the app (a web page, WhatsApp): shown with an arrow-out.
  final bool external;
  final Key? key;
}

/// A bold heading over a bordered card of rows.
class _Group extends StatelessWidget {
  const _Group({required this.title, required this.rows});

  final String title;
  final List<_Row> rows;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        SectionTitle(title: title, padding: EdgeInsets.zero),
        const SizedBox(height: AppSpacing.sm),
        DecoratedBox(
          decoration: BoxDecoration(
            color: theme.colorScheme.surface,
            borderRadius: BorderRadius.circular(AppRadius.lg),
            border: Border.all(color: theme.dividerColor),
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(AppRadius.lg),
            child: Material(
              type: MaterialType.transparency,
              child: Column(
                children: <Widget>[
                  for (int i = 0; i < rows.length; i++) ...<Widget>[
                    if (i > 0)
                      const Divider(height: 1, indent: AppSpacing.md + 36),
                    _RowTile(row: rows[i]),
                  ],
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _RowTile extends StatelessWidget {
  const _RowTile({required this.row});

  final _Row row;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return ButtonInk(
      key: row.key,
      onTap: row.onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(
          minHeight: AppSpacing.minTapTarget + 4,
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.md,
            vertical: AppSpacing.sm + 2,
          ),
          child: Row(
            children: <Widget>[
              Icon(row.icon, size: 22, color: theme.colorScheme.onSurface),
              const SizedBox(width: AppSpacing.sm + AppSpacing.xs + 2),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      row.label,
                      style: theme.textTheme.bodyLarge?.copyWith(
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    if (row.detail != null)
                      Text(
                        row.detail!,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Icon(
                row.external
                    ? PhosphorIconsLight.arrowSquareOut
                    : AppIcons.chevronRight,
                size: 18,
                color: theme.colorScheme.outline,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// WhatsApp (once the shop has set a number), questions and answers,
/// contact, and the branch finder.
class _HelpGroup extends ConsumerWidget {
  const _HelpGroup();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final String? digits = ref.watch(whatsappNumberProvider).value;
    return _Group(
      title: 'Help',
      rows: <_Row>[
        if (digits != null)
          _Row(
            key: const Key('account-whatsapp'),
            icon: AppIcons.whatsapp,
            label: 'Chat with us on WhatsApp',
            external: true,
            onTap: () => _openWhatsApp(
              whatsappUri(digits, text: 'Hello Optex, I have a question.'),
            ),
          ),
        _Row(
          icon: PhosphorIconsLight.question,
          label: 'Questions and answers',
          external: true,
          onTap: () => openWebPage(LegalPage.faq.uri),
        ),
        _Row(
          icon: PhosphorIconsLight.envelopeSimple,
          label: 'Contact us',
          detail: 'Orders, lenses or a visit',
          onTap: () => context.push(Routes.contact),
        ),
        _Row(
          icon: AppIcons.branches,
          label: 'Find a branch',
          onTap: () => context.go(Routes.branches),
        ),
      ],
    );
  }

  Future<void> _openWhatsApp(Uri uri) async {
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {
      // Fall through to the message below.
    }
    showAppMessage("Couldn't open WhatsApp.", isError: true);
  }
}

/// The policies, each opening the storefront page.
class _AboutGroup extends StatelessWidget {
  const _AboutGroup();

  static const Map<LegalPage, IconData> _icons = <LegalPage, IconData>{
    LegalPage.privacy: PhosphorIconsLight.lockSimple,
    LegalPage.terms: PhosphorIconsLight.fileText,
    LegalPage.returns: AppIcons.returns,
    LegalPage.delivery: AppIcons.delivery,
    LegalPage.warranty: AppIcons.shield,
  };

  @override
  Widget build(BuildContext context) {
    return _Group(
      title: 'About',
      rows: <_Row>[
        for (final MapEntry<LegalPage, IconData> e in _icons.entries)
          _Row(
            icon: e.value,
            label: e.key.label,
            external: true,
            onTap: () => openWebPage(e.key.uri),
          ),
      ],
    );
  }
}

/// Sign out, and the way to delete the account.
class _AccountActions extends ConsumerStatefulWidget {
  const _AccountActions();

  @override
  ConsumerState<_AccountActions> createState() => _AccountActionsState();
}

class _AccountActionsState extends ConsumerState<_AccountActions> {
  bool _busy = false;

  Future<void> _confirmAndSignOut() async {
    final bool confirmed = await showChoiceSheet(
      context,
      title: 'Sign out?',
      message:
          'Your orders, prescriptions and saved frames stay on your account. '
          'Sign in again any time to see them.',
      secondaryLabel: 'Stay signed in',
      primaryLabel: 'Sign out',
      icon: PhosphorIconsLight.signOut,
    );
    if (!confirmed || !mounted) return;

    setState(() => _busy = true);
    // `logout()` is best-effort server-side but always clears local storage,
    // so this cannot fail in a way that leaves a usable token on the device.
    // No navigation afterwards: `/account` is a protected route, so the
    // router's redirect moves the user once the session is gone.
    await ref.read(authControllerProvider.notifier).logout();
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Color danger = theme.colorScheme.error;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        OutlinedButton.icon(
          key: const Key('account-sign-out'),
          onPressed: _busy ? null : _confirmAndSignOut,
          icon: _busy
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Icon(PhosphorIconsLight.signOut, size: 18),
          label: const Text('Sign out'),
        ),
        const SizedBox(height: AppSpacing.xs),
        TextButton.icon(
          key: const Key('account-delete'),
          onPressed: _busy ? null : () => context.push(Routes.deleteAccount),
          style: TextButton.styleFrom(foregroundColor: danger),
          icon: const Icon(AppIcons.trash, size: 18),
          label: const Text('Delete my account'),
        ),
      ],
    );
  }
}

/// Shown in place of the profile when nobody is signed in.
class _SignInCard extends StatelessWidget {
  const _SignInCard();

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Container(
      key: const Key('account-sign-in-card'),
      padding: const EdgeInsets.all(AppSpacing.lg),
      decoration: BoxDecoration(
        color: theme.colorScheme.surface,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(color: theme.dividerColor),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Container(
            width: 56,
            height: 56,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: theme.colorScheme.primary.withValues(alpha: 0.08),
              shape: BoxShape.circle,
            ),
            child: Icon(
              PhosphorIconsLight.userCircle,
              size: 32,
              color: theme.colorScheme.primary,
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          Text(
            'Welcome to Optex',
            style: theme.textTheme.titleLarge?.copyWith(
              fontWeight: FontWeight.w800,
            ),
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            'Sign in to follow your orders, keep your prescriptions in one '
            'place and book eye tests.',
            style: theme.textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          FilledButton(
            key: const Key('account-sign-in'),
            onPressed: () => context.push(Routes.login),
            child: const Text('Sign in'),
          ),
          const SizedBox(height: AppSpacing.sm),
          OutlinedButton(
            onPressed: () => context.push(Routes.signup),
            child: const Text('Create an account'),
          ),
        ],
      ),
    );
  }
}

class _Footer extends ConsumerWidget {
  const _Footer();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final String? version = ref.watch(appVersionProvider).value;
    final TextStyle? muted = theme.textTheme.bodySmall?.copyWith(
      color: theme.colorScheme.outline,
    );
    return Padding(
      padding: const EdgeInsets.only(top: AppSpacing.sm),
      child: Column(
        children: <Widget>[
          Opacity(opacity: 0.5, child: const OptexLogo(height: 20)),
          const SizedBox(height: AppSpacing.sm),
          Text('Optex Opticians, Kenya', style: muted),
          if (version != null)
            Text(version, key: const Key('account-version'), style: muted),
        ],
      ),
    );
  }
}
