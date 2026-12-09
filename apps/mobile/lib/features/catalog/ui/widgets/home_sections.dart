import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/providers.dart';
import '../../../../core/router/routes.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../account/domain/profile.dart';
import '../../../account/state/account_providers.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_strings.dart';
import '../../domain/category.dart';
import '../../domain/testimonial.dart';
import '../../state/catalog_providers.dart';
import 'catalog_sizes.dart';
import 'category_sheet.dart';
import 'product_image.dart';
import 'skeleton.dart';
import 'star_rating.dart';

/// The avatar that opens the account (signed in) or sign-in (signed out).
class HomeAvatar extends ConsumerWidget {
  const HomeAvatar({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AuthState auth = ref.watch(authControllerProvider);
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final bool signedIn = auth.isAuthenticated;
    final String initials = signedIn ? initialsOf(customerName(ref, auth)) : '';

    return Semantics(
      button: true,
      label: signedIn ? CatalogStrings.openAccount : CatalogStrings.signIn,
      excludeSemantics: true,
      child: PressScale(
        child: Material(
          color: signedIn
              ? scheme.primary
              : scheme.primary.withValues(alpha: 0.08),
          shape: const CircleBorder(),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: () => context.push(signedIn ? Routes.account : Routes.login),
            child: SizedBox.square(
              dimension: CatalogSizes.avatar,
              child: Center(
                child: signedIn && initials.isNotEmpty
                    ? Text(
                        initials,
                        style: Theme.of(context).textTheme.labelLarge?.copyWith(
                          color: scheme.onPrimary,
                          fontWeight: FontWeight.w700,
                        ),
                      )
                    : Icon(AppIcons.user, color: scheme.primary),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// "Hi, Wanjiru" and one line under it. Location-free: the app does not know
/// where the customer is and does not pretend to.
/// The customer's name as they gave it: the profile's full name once it has
/// loaded, otherwise what the session carries. The session's display name
/// falls back to the email's local part, which reads badly in a greeting, so
/// it comes last.
String? customerName(WidgetRef ref, AuthState auth) {
  final MeProfile? profile = ref.watch(profileProvider).value;
  for (final String? candidate in <String?>[
    profile?.fullName,
    auth.user?.fullName,
    auth.user?.displayName,
  ]) {
    if (candidate != null && candidate.trim().isNotEmpty) {
      return candidate.trim();
    }
  }
  return null;
}

String _capitalised(String word) =>
    word.isEmpty ? word : '${word[0].toUpperCase()}${word.substring(1)}';

class HomeGreeting extends ConsumerWidget {
  const HomeGreeting({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AuthState auth = ref.watch(authControllerProvider);
    final ThemeData theme = Theme.of(context);
    final String? full = auth.isAuthenticated ? customerName(ref, auth) : null;
    final String? name = full == null || full.isEmpty
        ? null
        : _capitalised(full.split(' ').first);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Text(
          name == null
              ? CatalogStrings.greetingSignedOut
              : CatalogStrings.greetingFor(name),
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: theme.textTheme.titleMedium?.copyWith(
            fontWeight: FontWeight.w800,
          ),
        ),
        Text(
          name == null
              ? CatalogStrings.greetingSubSignedOut
              : CatalogStrings.greetingSubSignedIn,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: theme.textTheme.bodySmall?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
        ),
      ],
    );
  }
}

/// The search pill. Its placeholder cycles through the real category names
/// ("Search sunglasses", …) so it hints at what is in the shop; with reduced
/// motion, or before the categories arrive, it holds the generic line.
class HomeSearchPill extends ConsumerStatefulWidget {
  const HomeSearchPill({super.key});

  @override
  ConsumerState<HomeSearchPill> createState() => _HomeSearchPillState();
}

class _HomeSearchPillState extends ConsumerState<HomeSearchPill> {
  static const Duration _interval = Duration(seconds: 3);

  Timer? _timer;
  int _tick = 0;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _timer?.cancel();
    if (MediaQuery.disableAnimationsOf(context)) return;
    _timer = Timer.periodic(_interval, (_) {
      if (mounted) setState(() => _tick++);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final List<Category> categories =
        ref.watch(categoriesProvider).value ?? const <Category>[];
    final String hint = categories.isEmpty
        ? CatalogStrings.searchPill
        : CatalogStrings.searchPillFor(
            categories[_tick % categories.length].name,
          );

    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        0,
        AppSpacing.md,
        AppSpacing.sm,
      ),
      child: Material(
        color: theme.colorScheme.surfaceContainerLow,
        shape: StadiumBorder(side: BorderSide(color: theme.dividerColor)),
        child: SizedBox(
          height: CatalogSizes.searchPill,
          child: Row(
            children: <Widget>[
              Expanded(
                child: Semantics(
                  button: true,
                  label: CatalogStrings.searchPill,
                  excludeSemantics: true,
                  child: InkWell(
                    customBorder: const StadiumBorder(),
                    onTap: () => context.push(Routes.search),
                    child: Row(
                      children: <Widget>[
                        const SizedBox(width: AppSpacing.md),
                        Icon(
                          AppIcons.search,
                          size: 20,
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                        const SizedBox(width: AppSpacing.sm),
                        Expanded(
                          child: AnimatedSwitcher(
                            duration: AppMotion.medium,
                            transitionBuilder:
                                (Widget child, Animation<double> a) =>
                                    FadeTransition(
                                      opacity: a,
                                      child: SlideTransition(
                                        position: Tween<Offset>(
                                          begin: const Offset(0, 0.4),
                                          end: Offset.zero,
                                        ).animate(a),
                                        child: child,
                                      ),
                                    ),
                            child: Align(
                              key: ValueKey<String>(hint),
                              alignment: Alignment.centerLeft,
                              child: Text(
                                hint,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: theme.textTheme.bodyMedium?.copyWith(
                                  color: theme.colorScheme.onSurfaceVariant,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              SizedBox(
                height: AppSpacing.lg,
                child: VerticalDivider(width: 1, color: theme.dividerColor),
              ),
              IconButton(
                tooltip: CatalogStrings.searchByCamera,
                icon: Icon(AppIcons.camera, color: theme.colorScheme.primary),
                onPressed: () => context.push(Routes.tryOn),
              ),
              const SizedBox(width: AppSpacing.xs),
            ],
          ),
        ),
      ),
    );
  }
}

/// "Shop by need": one photo tile per category. The API has no category
/// images, so each tile borrows the photo of a frame in that category; a
/// category with no photographed frame shows a plain glyph.
class NeedTiles extends ConsumerWidget {
  const NeedTiles({super.key, required this.categories});

  final List<Category> categories;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return SizedBox(
      height: needTilesHeight(context),
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
        itemCount: categories.length,
        separatorBuilder: (BuildContext context, int index) =>
            const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
        itemBuilder: (BuildContext context, int index) =>
            _NeedTile(category: categories[index]),
      ),
    );
  }
}

class _NeedTile extends ConsumerWidget {
  const _NeedTile({required this.category});

  final Category category;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final ThemeData theme = Theme.of(context);
    final AsyncValue<String?> cover = ref.watch(
      categoryCoverProvider(category.slug),
    );
    return Semantics(
      button: true,
      label: category.name,
      excludeSemantics: true,
      child: PressScale(
        child: GestureDetector(
          onTap: () => showCategorySheet(context, category),
          child: SizedBox(
            width: CatalogSizes.needTile,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                ClipRRect(
                  borderRadius: BorderRadius.circular(AppRadius.lg),
                  child: Container(
                    width: CatalogSizes.needTile,
                    height: CatalogSizes.needTile,
                    color: theme.colorScheme.surfaceContainerLow,
                    child: cover.isLoading
                        ? const Shimmer(child: ShimmerBox(radius: 0))
                        : ProductImage(url: cover.value),
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                Text(
                  category.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.labelLarge?.copyWith(
                    fontWeight: FontWeight.w700,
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

/// A wide card on the home screen: an icon disc, a title, a line, and an
/// arrow link. [tone] tints the disc and the card.
class PromoCard extends StatelessWidget {
  const PromoCard({
    super.key,
    required this.icon,
    required this.title,
    required this.body,
    required this.cta,
    required this.onTap,
    this.tone,
  });

  final IconData icon;
  final String title;
  final String body;
  final String cta;
  final VoidCallback onTap;
  final Color? tone;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Color accent = tone ?? theme.colorScheme.primary;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
      child: PressScale(
        scale: 0.985,
        child: Material(
          color: accent.withValues(alpha: 0.06),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppRadius.lg),
            side: BorderSide(color: accent.withValues(alpha: 0.16)),
          ),
          child: InkWell(
            borderRadius: BorderRadius.circular(AppRadius.lg),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.md),
              child: Row(
                children: <Widget>[
                  Container(
                    width: AppSpacing.minTapTarget,
                    height: AppSpacing.minTapTarget,
                    decoration: BoxDecoration(
                      color: accent.withValues(alpha: 0.12),
                      shape: BoxShape.circle,
                    ),
                    child: Icon(icon, color: accent),
                  ),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          title,
                          style: theme.textTheme.titleSmall?.copyWith(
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
                        const SizedBox(height: AppSpacing.sm),
                        Row(
                          children: <Widget>[
                            Flexible(
                              child: Text(
                                cta,
                                style: theme.textTheme.labelLarge?.copyWith(
                                  color: accent,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                            const SizedBox(width: AppSpacing.xs),
                            Icon(
                              PhosphorIconsRegular.arrowRight,
                              size: 16,
                              color: accent,
                            ),
                          ],
                        ),
                      ],
                    ),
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

/// Customer quotes from `GET /testimonials`, as a horizontal row. Purely
/// decorative, so it stays out of the way: nothing while loading beyond a
/// placeholder, and nothing at all if there are none or the request fails.
class TestimonialsSection extends ConsumerWidget {
  const TestimonialsSection({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<List<Testimonial>> quotes = ref.watch(
      testimonialsProvider,
    );
    final List<Testimonial>? data = quotes.value;
    if (quotes.isLoading && data == null) {
      return const Column(
        children: <Widget>[
          SectionTitle(title: CatalogStrings.testimonialsTitle),
          CardSkeleton(height: 150),
        ],
      );
    }
    if (data == null || data.isEmpty) return const SizedBox.shrink();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        const SectionTitle(title: CatalogStrings.testimonialsTitle),
        SizedBox(
          height: MediaQuery.textScalerOf(context).scale(176),
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
            itemCount: data.length,
            separatorBuilder: (BuildContext context, int index) =>
                const SizedBox(width: AppSpacing.sm + AppSpacing.xs),
            itemBuilder: (BuildContext context, int index) =>
                _QuoteCard(quote: data[index]),
          ),
        ),
      ],
    );
  }
}

class _QuoteCard extends StatelessWidget {
  const _QuoteCard({required this.quote});

  final Testimonial quote;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Container(
      width: CatalogSizes.testimonialWidth,
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: theme.colorScheme.surface,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(color: theme.dividerColor),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(
                PhosphorIconsFill.quotes,
                size: 20,
                color: theme.colorScheme.primary.withValues(alpha: 0.5),
              ),
              const Spacer(),
              if (quote.rating > 0)
                Semantics(
                  label: CatalogStrings.testimonialStars(quote.rating),
                  excludeSemantics: true,
                  child: Stars(value: quote.rating.toDouble(), size: 14),
                ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          Expanded(
            child: Text(
              quote.quote,
              maxLines: 4,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.bodyMedium?.copyWith(height: 1.35),
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: <Widget>[
              CircleAvatar(
                radius: 14,
                backgroundColor: AppColors.brandBlue.withValues(alpha: 0.1),
                child: Text(
                  quote.initials,
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: AppColors.brandBlue,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Text(
                  quote.location == null
                      ? quote.name
                      : '${quote.name} · ${quote.location}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.labelMedium?.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
