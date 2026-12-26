import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/providers.dart';
import '../../../core/router/routes.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';

/// The Eye test tab.
///
/// Book a test, send us a prescription, fill the intake form, and find the
/// appointments and prescriptions already on file — the things that make this
/// an optician's app rather than a shop, behind one front door.
class CareHubScreen extends ConsumerWidget {
  const CareHubScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final bool signedIn = ref.watch(authControllerProvider).isAuthenticated;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Eye test'),
        actions: const <Widget>[HeaderActions()],
      ),
      body: ListView(
        padding: const EdgeInsets.only(bottom: AppSpacing.lg),
        children: <Widget>[
          const FadeSlideIn(
            child: Padding(
              padding: EdgeInsets.fromLTRB(
                AppSpacing.md,
                AppSpacing.sm,
                AppSpacing.md,
                0,
              ),
              child: _Hero(),
            ),
          ),
          if (!signedIn)
            FadeSlideIn(
              index: 1,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.md,
                  AppSpacing.md,
                  AppSpacing.md,
                  0,
                ),
                child: _SignInNudge(onSignIn: () => context.push(Routes.login)),
              ),
            ),
          const SectionTitle(title: 'Book and prepare'),
          FadeSlideIn(
            index: 2,
            child: _ServiceCard(
              icon: AppIcons.calendar,
              title: 'Book an eye test',
              body:
                  'Pick a branch, a day and a time. You pay for the test at '
                  'the branch.',
              onTap: () => context.push(Routes.appointmentBooking),
            ),
          ),
          FadeSlideIn(
            index: 3,
            child: _ServiceCard(
              icon: AppIcons.camera,
              title: 'Send a prescription',
              body: 'Photograph the paper one and we will do the rest.',
              onTap: () => context.push(Routes.prescriptionUpload),
            ),
          ),
          FadeSlideIn(
            index: 4,
            child: _ServiceCard(
              icon: PhosphorIconsLight.clipboardText,
              title: 'Your eye health',
              body: 'Fill this in before your visit to make it shorter.',
              onTap: () => context.push(Routes.eyeCare),
            ),
          ),
          const SectionTitle(title: 'Your records'),
          FadeSlideIn(
            index: 5,
            child: _RecordsGroup(
              rows: <_RecordRow>[
                _RecordRow(
                  icon: AppIcons.clock,
                  title: 'My appointments',
                  body: 'Upcoming and past visits',
                  onTap: () => context.push(Routes.appointments),
                ),
                _RecordRow(
                  icon: AppIcons.upload,
                  title: 'My prescriptions',
                  body: 'Issued, uploaded and typed in, in one place',
                  onTap: () => context.push(Routes.prescriptions),
                ),
                _RecordRow(
                  icon: PhosphorIconsLight.sealCheck,
                  title: 'Issued by our optometrists',
                  body: 'From your eye tests at Optex',
                  onTap: () => context.push(Routes.issuedPrescriptions),
                ),
              ],
            ),
          ),
          const SectionTitle(title: 'How it works'),
          const FadeSlideIn(index: 6, child: _HowItWorks()),
          const FadeSlideIn(index: 7, child: _PrivacyLine()),
        ],
      ),
      bottomNavigationBar: StickyActionBar(
        primary: FilledButton.icon(
          onPressed: () => context.push(Routes.appointmentBooking),
          icon: const Icon(AppIcons.calendar, size: 18),
          label: const Text('Book an eye test'),
        ),
      ),
    );
  }
}

// ─── Hero ───────────────────────────────────────────────────────────────────

class _Hero extends StatelessWidget {
  const _Hero();

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Color onHero = theme.colorScheme.onPrimary;
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(AppRadius.xl),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: <Color>[
            theme.colorScheme.primary,
            Color.lerp(theme.colorScheme.primary, AppColors.brandDark, 0.45)!,
          ],
        ),
      ),
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.lg,
        AppSpacing.lg,
        AppSpacing.md,
        AppSpacing.md,
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.sm,
                    vertical: AppSpacing.xs,
                  ),
                  decoration: BoxDecoration(
                    color: onHero.withValues(alpha: 0.16),
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                  ),
                  child: Text(
                    'Eye care at Optex',
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: onHero,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.3,
                    ),
                  ),
                ),
                const SizedBox(height: AppSpacing.md),
                Text(
                  'Your eyes, looked after',
                  style: theme.textTheme.headlineSmall?.copyWith(
                    color: onHero,
                    fontWeight: FontWeight.w700,
                    height: 1.15,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                Text(
                  'Book an eye test with an optometrist at a branch near you.',
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: onHero.withValues(alpha: 0.85),
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                TextButton.icon(
                  onPressed: () => context.push(Routes.contact),
                  style: TextButton.styleFrom(
                    foregroundColor: onHero,
                    padding: EdgeInsets.zero,
                    visualDensity: VisualDensity.compact,
                  ),
                  icon: const Icon(AppIcons.help, size: 16),
                  label: const Text('Questions? Talk to us'),
                ),
              ],
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          const _HeroArt(size: 104),
        ],
      ),
    );
  }
}

/// An eye in a soft halo, a pair of glasses and two sparkles, drawn from
/// Phosphor glyphs and floating gently. Holds still with reduced motion.
class _HeroArt extends StatefulWidget {
  const _HeroArt({required this.size});

  final double size;

  @override
  State<_HeroArt> createState() => _HeroArtState();
}

class _HeroArtState extends State<_HeroArt>
    with SingleTickerProviderStateMixin {
  late final AnimationController _loop = AnimationController(
    vsync: this,
    duration: AppMotion.float,
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _loop.stop();
      _loop.value = 0;
    } else if (!_loop.isAnimating) {
      _loop.repeat();
    }
  }

  @override
  void dispose() {
    _loop.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final Color on = scheme.onPrimary;
    final double s = widget.size;
    return ExcludeSemantics(
      child: SizedBox.square(
        dimension: s,
        child: AnimatedBuilder(
          animation: _loop,
          builder: (BuildContext context, _) {
            final double phase = _loop.value * 2 * math.pi;
            final double lift = math.sin(phase);
            return Stack(
              alignment: Alignment.center,
              children: <Widget>[
                Transform.scale(
                  scale: 1 + 0.04 * math.cos(phase),
                  child: Container(
                    width: s * 0.86,
                    height: s * 0.86,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: on.withValues(alpha: 0.12),
                    ),
                  ),
                ),
                Container(
                  width: s * 0.6,
                  height: s * 0.6,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: on.withValues(alpha: 0.14),
                  ),
                ),
                Transform.translate(
                  offset: Offset(0, -s * 0.03 * lift),
                  child: Icon(
                    PhosphorIconsLight.eye,
                    size: s * 0.46,
                    color: on,
                  ),
                ),
                Positioned(
                  right: s * 0.02,
                  bottom: s * 0.06,
                  child: Transform.rotate(
                    angle: -0.18 + 0.06 * lift,
                    child: Container(
                      padding: EdgeInsets.all(s * 0.05),
                      decoration: BoxDecoration(
                        color: scheme.secondary,
                        shape: BoxShape.circle,
                      ),
                      child: Icon(
                        PhosphorIconsFill.eyeglasses,
                        size: s * 0.2,
                        color: scheme.onSecondary,
                      ),
                    ),
                  ),
                ),
                Positioned(
                  left: s * 0.06,
                  top: s * 0.08,
                  child: Opacity(
                    opacity: 0.5 + 0.5 * (math.sin(phase) * 0.5 + 0.5),
                    child: Icon(
                      PhosphorIconsFill.sparkle,
                      size: s * 0.14,
                      color: on,
                    ),
                  ),
                ),
                Positioned(
                  right: s * 0.14,
                  top: s * 0.02,
                  child: Opacity(
                    opacity: 0.4 + 0.6 * (math.cos(phase) * 0.5 + 0.5),
                    child: Icon(
                      PhosphorIconsFill.sparkle,
                      size: s * 0.09,
                      color: on,
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _SignInNudge extends StatelessWidget {
  const _SignInNudge({required this.onSignIn});

  final VoidCallback onSignIn;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Container(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.sm,
        AppSpacing.xs,
        AppSpacing.sm,
      ),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(AppRadius.md),
        border: Border.all(color: theme.dividerColor),
      ),
      child: Row(
        children: <Widget>[
          Icon(AppIcons.user, size: 18, color: theme.colorScheme.primary),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Text(
              'Sign in to book and keep your records in one place.',
              style: theme.textTheme.bodySmall,
            ),
          ),
          TextButton(onPressed: onSignIn, child: const Text('Sign in')),
        ],
      ),
    );
  }
}

// ─── Services ───────────────────────────────────────────────────────────────

class _ServiceCard extends StatelessWidget {
  const _ServiceCard({
    required this.icon,
    required this.title,
    required this.body,
    required this.onTap,
  });

  final IconData icon;
  final String title;
  final String body;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        0,
        AppSpacing.md,
        AppSpacing.sm + AppSpacing.xs,
      ),
      child: PressScale(
        child: Material(
          color: theme.colorScheme.surface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppRadius.lg),
            side: BorderSide(color: theme.dividerColor),
          ),
          clipBehavior: Clip.antiAlias,
          child: ButtonInk(
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.md),
              child: Row(
                children: <Widget>[
                  Container(
                    width: 52,
                    height: 52,
                    decoration: BoxDecoration(
                      color: theme.colorScheme.primary.withValues(alpha: 0.08),
                      borderRadius: BorderRadius.circular(AppRadius.md),
                    ),
                    child: Icon(
                      icon,
                      size: 26,
                      color: theme.colorScheme.primary,
                    ),
                  ),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          title,
                          style: theme.textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          body,
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Icon(
                    AppIcons.chevronRight,
                    size: 18,
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _RecordRow {
  const _RecordRow({
    required this.icon,
    required this.title,
    required this.body,
    required this.onTap,
  });

  final IconData icon;
  final String title;
  final String body;
  final VoidCallback onTap;
}

/// Three record shortcuts in one hairline card, divided.
class _RecordsGroup extends StatelessWidget {
  const _RecordsGroup({required this.rows});

  final List<_RecordRow> rows;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
      child: Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          color: theme.colorScheme.surface,
          borderRadius: BorderRadius.circular(AppRadius.lg),
          border: Border.all(color: theme.dividerColor),
        ),
        child: Column(
          children: <Widget>[
            for (int i = 0; i < rows.length; i++) ...<Widget>[
              if (i > 0)
                const Divider(
                  height: 1,
                  indent: AppSpacing.md + 36 + AppSpacing.md,
                ),
              PressScale(
                scale: 0.985,
                child: ButtonInk(
                  onTap: rows[i].onTap,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AppSpacing.md,
                      vertical: AppSpacing.sm + AppSpacing.xs,
                    ),
                    child: Row(
                      children: <Widget>[
                        SizedBox.square(
                          dimension: 36,
                          child: Icon(
                            rows[i].icon,
                            size: 22,
                            color: theme.colorScheme.primary,
                          ),
                        ),
                        const SizedBox(width: AppSpacing.md),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                rows[i].title,
                                style: theme.textTheme.titleSmall?.copyWith(
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              Text(
                                rows[i].body,
                                style: theme.textTheme.bodySmall?.copyWith(
                                  color: theme.colorScheme.onSurfaceVariant,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Icon(
                          AppIcons.chevronRight,
                          size: 18,
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

// ─── How it works ───────────────────────────────────────────────────────────

class _HowItWorks extends StatelessWidget {
  const _HowItWorks();

  static const List<(IconData, String, String)> _steps =
      <(IconData, String, String)>[
        (
          AppIcons.calendar,
          'Pick a branch and a time',
          'Choose the branch and a slot that suits you. We text you to '
              'confirm.',
        ),
        (
          AppIcons.eyeTest,
          'Come in for your test',
          'Bring your current glasses and any prescription you have.',
        ),
        (
          AppIcons.prescription,
          'Get your prescription',
          'What your optometrist issues appears in the app, ready when you '
              'choose frames.',
        ),
      ];

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Color line = theme.colorScheme.primary.withValues(alpha: 0.2);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
      child: Column(
        children: <Widget>[
          for (int i = 0; i < _steps.length; i++)
            IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  SizedBox(
                    width: 40,
                    child: Column(
                      children: <Widget>[
                        Container(
                          width: 32,
                          height: 32,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: theme.colorScheme.primary,
                            shape: BoxShape.circle,
                          ),
                          child: Text(
                            '${i + 1}',
                            style: theme.textTheme.labelLarge?.copyWith(
                              color: theme.colorScheme.onPrimary,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        if (i < _steps.length - 1)
                          Expanded(
                            child: Container(
                              width: 2,
                              margin: const EdgeInsets.symmetric(
                                vertical: AppSpacing.xs,
                              ),
                              color: line,
                            ),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Padding(
                      padding: EdgeInsets.only(
                        top: 5,
                        bottom: i < _steps.length - 1 ? AppSpacing.lg : 0,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Row(
                            children: <Widget>[
                              Icon(
                                _steps[i].$1,
                                size: 18,
                                color: theme.colorScheme.primary,
                              ),
                              const SizedBox(width: AppSpacing.sm),
                              Expanded(
                                child: Text(
                                  _steps[i].$2,
                                  style: theme.textTheme.titleSmall?.copyWith(
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: AppSpacing.xs),
                          Text(
                            _steps[i].$3,
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: theme.colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _PrivacyLine extends StatelessWidget {
  const _PrivacyLine();

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.lg,
        AppSpacing.md,
        0,
      ),
      child: Container(
        padding: const EdgeInsets.all(AppSpacing.md),
        decoration: BoxDecoration(
          color: theme.colorScheme.primary.withValues(alpha: 0.05),
          borderRadius: BorderRadius.circular(AppRadius.md),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            FirstLineIcon(
              AppIcons.shield,
              size: 18,
              style: theme.textTheme.bodySmall,
              color: theme.colorScheme.primary,
            ),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: Text(
                'Your prescriptions are stored privately, and only your '
                'optician can open them.',
                style: theme.textTheme.bodySmall,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
