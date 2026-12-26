import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../../core/models/money.dart';
import '../../../../core/models/paginated.dart';
import '../../../../core/router/routes.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_links.dart';
import '../../catalog_strings.dart';
import '../../domain/category.dart';
import '../../domain/product.dart';
import '../../domain/promo_banner.dart';
import '../../state/catalog_providers.dart';
import 'catalog_sizes.dart';
import 'frame_cutout.dart';
import 'product_image.dart';

/// One page of the home banner.
sealed class HeroSlide {
  const HeroSlide();
}

/// A banner uploaded in admin (Promotions): its artwork fills the page.
class UploadedSlide extends HeroSlide {
  const UploadedSlide(this.banner);

  final PromoBanner banner;
}

/// Backdrop and ink of a drawn banner.
enum StoryTone { brand, night, mint, sun }

/// A banner the app draws itself: a coloured backdrop, frame cut-outs or an
/// icon, a short headline and one call to action. Used until the owner
/// uploads banners, so Home never opens on an empty slot.
class StorySlide extends HeroSlide {
  const StorySlide({
    required this.kicker,
    required this.title,
    required this.body,
    required this.cta,
    required this.location,
    required this.tone,
    this.cutouts = const <String>[],
    this.icon,
  });

  final String kicker;
  final String title;
  final String body;
  final String cta;

  /// In-app route the banner opens.
  final String location;
  final StoryTone tone;

  /// Up to three cut-out URLs, the first drawn largest.
  final List<String> cutouts;

  /// Drawn instead of cut-outs when there are none.
  final IconData? icon;
}

/// The drawn banners, from live data only.
///
/// Every figure is read, never assumed: the style count and starting price
/// come from the catalogue (the price only when the sample holds the whole
/// range, so "from" is true), and the kids banner only appears when there is
/// a kids frame to show. Delivery terms live in the promo strip underneath,
/// so the two never repeat each other.
List<StorySlide> builtInStories({
  required List<Product> products,
  required int total,
  required List<Category> categories,
}) {
  final List<Product> cut = products
      .where((Product p) => p.cutoutUrl != null)
      .toList(growable: false);

  // Three frames of different shapes read as a range, not one style thrice.
  final List<String> varied = <String>[];
  final Set<String> shapes = <String>{};
  for (final Product p in cut) {
    if (shapes.add((p.frameShape ?? p.id).toLowerCase())) {
      varied.add(p.cutoutUrl!);
    }
    if (varied.length == 3) break;
  }

  final List<StorySlide> slides = <StorySlide>[];

  if (products.isNotEmpty) {
    final bool wholeRange = products.length >= total;
    num? from;
    for (final Product p in products) {
      if (p.priceKes > 0 && (from == null || p.priceKes < from)) {
        from = p.priceKes;
      }
    }
    final int count = total > 0 ? total : products.length;
    slides.add(
      StorySlide(
        kicker: CatalogStrings.storyFramesKicker,
        title: CatalogStrings.storyFramesTitle,
        body: wholeRange && from != null
            ? CatalogStrings.storyFramesBody(count, formatKes(from))
            : CatalogStrings.shapeCount(count),
        cta: CatalogStrings.storyFramesCta,
        location: shopLocation(everything: true),
        tone: StoryTone.brand,
        cutouts: varied,
      ),
    );
  }

  slides.add(
    StorySlide(
      kicker: CatalogStrings.storyTryOnKicker,
      title: CatalogStrings.storyTryOnTitle,
      body: CatalogStrings.storyTryOnBody,
      cta: CatalogStrings.storyTryOnCta,
      location: Routes.tryOn,
      tone: StoryTone.night,
      cutouts: varied.length > 1
          ? <String>[varied[1]]
          : varied.take(1).toList(growable: false),
      icon: AppIcons.tryOn,
    ),
  );

  slides.add(
    const StorySlide(
      kicker: CatalogStrings.storyEyeKicker,
      title: CatalogStrings.storyEyeTitle,
      body: CatalogStrings.storyEyeBody,
      cta: CatalogStrings.storyEyeCta,
      location: Routes.appointmentBooking,
      tone: StoryTone.mint,
      icon: AppIcons.eyeTest,
    ),
  );

  Category? kids;
  for (final Category c in categories) {
    if (c.slug.toLowerCase().contains('kid')) {
      kids = c;
      break;
    }
  }
  if (kids != null) {
    String? kidsCut;
    for (final Product p in cut) {
      if (p.categoryId == kids.id || (p.gender ?? '').toLowerCase() == 'kids') {
        kidsCut = p.cutoutUrl;
        break;
      }
    }
    if (kidsCut != null) {
      slides.add(
        StorySlide(
          kicker: CatalogStrings.storyKidsKicker,
          title: CatalogStrings.storyKidsTitle,
          body: CatalogStrings.storyKidsBody,
          cta: CatalogStrings.storyKidsCta,
          location: categoryLocation(kids.slug),
          tone: StoryTone.sun,
          cutouts: <String>[kidsCut],
        ),
      );
    }
  }

  return slides;
}

/// The full-width banner at the top of Home.
///
/// Uploaded banners (admin → Promotions, `GET /banners`) take the slot when
/// there are any; otherwise the app draws its own from live data. A failed
/// banner request falls back to the drawn ones, so the page never opens on
/// an error.
class HomeHero extends ConsumerWidget {
  const HomeHero({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final AsyncValue<List<PromoBanner>> banners = ref.watch(
      activeBannersProvider,
    );
    final List<PromoBanner> uploaded = banners.value ?? const <PromoBanner>[];
    if (uploaded.isNotEmpty) {
      return HeroCarousel(
        slides: <HeroSlide>[
          for (final PromoBanner b in uploaded) UploadedSlide(b),
        ],
      );
    }

    final AsyncValue<Paginated<Product>> showcase = ref.watch(
      homeShowcaseProvider,
    );
    if (banners.isLoading || showcase.isLoading) {
      return const _HeroSkeleton();
    }
    final Paginated<Product>? page = showcase.value;
    return HeroCarousel(
      slides: builtInStories(
        products: page?.items ?? const <Product>[],
        total: page?.total ?? 0,
        categories: ref.watch(categoriesProvider).value ?? const <Category>[],
      ),
    );
  }
}

double _heroHeight(BuildContext context) {
  final double width = MediaQuery.sizeOf(context).width;
  return (width * CatalogSizes.heroAspect).clamp(
    CatalogSizes.heroMin,
    CatalogSizes.heroMax,
  );
}

class _HeroSkeleton extends StatelessWidget {
  const _HeroSkeleton();

  @override
  Widget build(BuildContext context) => SizedBox(
    height: _heroHeight(context),
    child: const Shimmer(child: ShimmerBox(radius: 0)),
  );
}

/// Edge-to-edge pages with pager dots laid over the bottom. Auto-advances,
/// pauses while touched, and holds still when reduced motion is on.
class HeroCarousel extends StatefulWidget {
  const HeroCarousel({super.key, required this.slides});

  final List<HeroSlide> slides;

  @override
  State<HeroCarousel> createState() => _HeroCarouselState();
}

class _HeroCarouselState extends State<HeroCarousel> {
  static const Duration _interval = Duration(seconds: 5);

  final PageController _controller = PageController();
  Timer? _timer;
  int _index = 0;
  bool _paused = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _restartTimer();
  }

  @override
  void didUpdateWidget(covariant HeroCarousel oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.slides.length != widget.slides.length) {
      if (_index >= widget.slides.length) _index = 0;
      _restartTimer();
    }
  }

  void _restartTimer() {
    _timer?.cancel();
    final bool animationsOff = MediaQuery.disableAnimationsOf(context);
    if (widget.slides.length <= 1 || animationsOff) return;
    _timer = Timer.periodic(_interval, (_) => _advance());
  }

  void _advance() {
    if (_paused || !mounted || !_controller.hasClients) return;
    final int next = (_index + 1) % widget.slides.length;
    unawaited(
      _controller.animateToPage(
        next,
        duration: AppMotion.slow,
        curve: AppMotion.enter,
      ),
    );
  }

  @override
  void dispose() {
    _timer?.cancel();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final int count = widget.slides.length;
    if (count == 0) return const SizedBox.shrink();
    final HeroSlide current = widget.slides[_index.clamp(0, count - 1)];
    final bool lightDots =
        current is UploadedSlide ||
        (current is StorySlide && _ToneStyle.of(current.tone).darkBackdrop);

    return SizedBox(
      height: _heroHeight(context),
      child: Stack(
        children: <Widget>[
          Listener(
            onPointerDown: (_) => _paused = true,
            onPointerUp: (_) => _paused = false,
            onPointerCancel: (_) => _paused = false,
            child: PageView.builder(
              controller: _controller,
              itemCount: count,
              onPageChanged: (int i) => setState(() => _index = i),
              itemBuilder: (BuildContext context, int i) {
                final HeroSlide slide = widget.slides[i];
                return Semantics(
                  label: CatalogStrings.bannerPosition(i + 1, count),
                  child: switch (slide) {
                    UploadedSlide() => _UploadedView(banner: slide.banner),
                    StorySlide() => _StoryView(story: slide),
                  },
                );
              },
            ),
          ),
          if (count > 1)
            Positioned(
              left: 0,
              right: 0,
              bottom: AppSpacing.sm + AppSpacing.xs,
              child: PagerDots(count: count, active: _index, onDark: lightDots),
            ),
        ],
      ),
    );
  }
}

class _ToneStyle {
  const _ToneStyle({
    required this.colors,
    required this.ink,
    required this.ctaBackground,
    required this.ctaInk,
    required this.darkBackdrop,
  });

  factory _ToneStyle.of(StoryTone tone) => switch (tone) {
    StoryTone.brand => const _ToneStyle(
      colors: <Color>[AppColors.brandBlue, AppColors.brandIndigo],
      ink: Colors.white,
      ctaBackground: Colors.white,
      ctaInk: AppColors.brandBlue,
      darkBackdrop: true,
    ),
    StoryTone.night => const _ToneStyle(
      colors: <Color>[AppColors.campaignNight, AppColors.brandDark],
      ink: Colors.white,
      ctaBackground: Colors.white,
      ctaInk: AppColors.campaignNight,
      darkBackdrop: true,
    ),
    StoryTone.mint => const _ToneStyle(
      colors: <Color>[AppColors.tintMint, AppColors.tintSky],
      ink: AppColors.brandDark,
      ctaBackground: AppColors.brandDark,
      ctaInk: Colors.white,
      darkBackdrop: false,
    ),
    StoryTone.sun => const _ToneStyle(
      colors: <Color>[AppColors.tintSun, AppColors.tintPeach],
      ink: AppColors.brandDark,
      ctaBackground: AppColors.brandRed,
      ctaInk: Colors.white,
      darkBackdrop: false,
    ),
  };

  final List<Color> colors;
  final Color ink;
  final Color ctaBackground;
  final Color ctaInk;
  final bool darkBackdrop;
}

class _StoryView extends StatelessWidget {
  const _StoryView({required this.story});

  final StorySlide story;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final _ToneStyle style = _ToneStyle.of(story.tone);
    final String flatTitle = story.title.replaceAll('\n', ' ');

    return Semantics(
      button: true,
      label: '${story.kicker}. $flatTitle. ${story.body}. ${story.cta}',
      excludeSemantics: true,
      onTap: () => context.push(story.location),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () => context.push(story.location),
        child: DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: style.colors,
            ),
          ),
          child: LayoutBuilder(
            builder: (BuildContext context, BoxConstraints box) {
              final double w = box.maxWidth;
              final double h = box.maxHeight;
              final Color ring = style.ink.withValues(alpha: 0.07);
              return Stack(
                clipBehavior: Clip.hardEdge,
                children: <Widget>[
                  // Two soft rings give the flat backdrop some depth.
                  Positioned(
                    right: -w * 0.22,
                    top: -w * 0.18,
                    child: _Ring(size: w * 0.8, color: ring),
                  ),
                  Positioned(
                    left: -w * 0.28,
                    bottom: -w * 0.34,
                    child: _Ring(size: w * 0.7, color: ring),
                  ),
                  Positioned(
                    top: AppSpacing.md,
                    right: AppSpacing.sm,
                    width: w * 0.64,
                    height: h * 0.44,
                    child: _StoryArt(story: story, style: style),
                  ),
                  Positioned(
                    left: AppSpacing.md + AppSpacing.xs,
                    right: AppSpacing.md + AppSpacing.xs,
                    bottom: AppSpacing.xl,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        _Kicker(text: story.kicker, ink: style.ink),
                        const SizedBox(height: AppSpacing.sm),
                        Text(
                          story.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.headlineSmall?.copyWith(
                            color: style.ink,
                            fontWeight: FontWeight.w800,
                            height: 1.12,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.xs + 2),
                        Text(
                          story.body,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.bodyMedium?.copyWith(
                            color: style.ink.withValues(alpha: 0.82),
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm + AppSpacing.xs),
                        _CtaPill(
                          label: story.cta,
                          background: style.ctaBackground,
                          ink: style.ctaInk,
                        ),
                      ],
                    ),
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

/// The picture half of a drawn banner: up to three cut-outs stacked at
/// slight angles, or a large icon in a disc.
class _StoryArt extends StatelessWidget {
  const _StoryArt({required this.story, required this.style});

  final StorySlide story;
  final _ToneStyle style;

  @override
  Widget build(BuildContext context) {
    final List<String> cuts = story.cutouts;
    if (cuts.isEmpty) {
      final IconData? icon = story.icon;
      if (icon == null) return const SizedBox.shrink();
      return LayoutBuilder(
        builder: (BuildContext context, BoxConstraints box) {
          final double d = box.maxHeight * 0.92;
          return Align(
            alignment: const Alignment(0.55, 0),
            child: Container(
              width: d,
              height: d,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: style.darkBackdrop
                    ? Colors.white.withValues(alpha: 0.1)
                    : Colors.white.withValues(alpha: 0.7),
              ),
              child: Icon(
                icon,
                size: d * 0.5,
                color: style.darkBackdrop ? Colors.white : AppColors.brandBlue,
              ),
            ),
          );
        },
      );
    }

    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints box) {
        final double w = box.maxWidth;
        return Stack(
          clipBehavior: Clip.none,
          children: <Widget>[
            if (cuts.length > 1)
              Align(
                alignment: const Alignment(-0.9, -1),
                child: SizedBox(
                  width: w * 0.6,
                  child: FrameCutout(url: cuts[1], angle: 0.14),
                ),
              ),
            if (cuts.length > 2)
              Align(
                alignment: const Alignment(1, 1),
                child: SizedBox(
                  width: w * 0.56,
                  child: FrameCutout(url: cuts[2], angle: -0.12),
                ),
              ),
            Align(
              alignment: cuts.length == 1
                  ? Alignment.center
                  : const Alignment(0.2, 0.1),
              child: SizedBox(
                width: w * (cuts.length == 1 ? 0.98 : 0.86),
                child: FrameCutout(url: cuts.first, angle: -0.05),
              ),
            ),
          ],
        );
      },
    );
  }
}

class _Ring extends StatelessWidget {
  const _Ring({required this.size, required this.color});

  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(
      shape: BoxShape.circle,
      border: Border.all(color: color, width: size * 0.09),
    ),
  );
}

class _Kicker extends StatelessWidget {
  const _Kicker({required this.text, required this.ink});

  final String text;
  final Color ink;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(
      horizontal: AppSpacing.sm + 2,
      vertical: AppSpacing.xs - 1,
    ),
    decoration: BoxDecoration(
      color: ink.withValues(alpha: 0.12),
      borderRadius: BorderRadius.circular(AppRadius.pill),
    ),
    child: Text(
      text.toUpperCase(),
      style: Theme.of(context).textTheme.labelSmall?.copyWith(
        color: ink,
        fontWeight: FontWeight.w800,
        letterSpacing: 1.1,
      ),
    ),
  );
}

class _CtaPill extends StatelessWidget {
  const _CtaPill({
    required this.label,
    required this.background,
    required this.ink,
  });

  final String label;
  final Color background;
  final Color ink;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(
      horizontal: AppSpacing.md - 2,
      vertical: AppSpacing.sm + 1,
    ),
    decoration: BoxDecoration(
      color: background,
      borderRadius: BorderRadius.circular(AppRadius.pill),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Text(
          label,
          style: Theme.of(context).textTheme.labelLarge
              ?.copyWith(color: ink, fontWeight: FontWeight.w800),
        ),
        const SizedBox(width: AppSpacing.xs + 2),
        Icon(AppIcons.arrowRight, size: 16, color: ink),
      ],
    ),
  );
}

/// An uploaded banner, edge to edge. Its headline (if any) sits on a scrim,
/// because banner artwork is arbitrary and white type on a pale photo is
/// unreadable.
class _UploadedView extends StatelessWidget {
  const _UploadedView({required this.banner});

  final PromoBanner banner;

  void _open(BuildContext context) {
    final String? target = banner.targetUrl?.trim();
    if (target == null || target.isEmpty) return;

    // A server-supplied in-app path. Unknown paths land on the router's own
    // "Page not found" screen, which is the right outcome for a banner that
    // points somewhere the app has not built yet.
    if (target.startsWith('/')) {
      context.push(target);
      return;
    }

    final Uri? uri = Uri.tryParse(target);
    if (uri == null) return;
    if (uri.scheme != 'http' && uri.scheme != 'https') return;
    unawaited(launchUrl(uri, mode: LaunchMode.externalApplication));
  }

  @override
  Widget build(BuildContext context) {
    final List<String> lines = banner.headlineLines;

    return Semantics(
      button: true,
      // A photo with no words of its own still needs a name to be read out.
      label: lines.isEmpty ? 'See this offer' : null,
      child: GestureDetector(
        onTap: () => _open(context),
        child: Stack(
          fit: StackFit.expand,
          children: <Widget>[
            ProductImage(url: banner.imageUrl, fit: BoxFit.cover, padding: 0),
            if (lines.isNotEmpty)
              DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.bottomCenter,
                    end: Alignment.topCenter,
                    colors: <Color>[
                      AppColors.brandDark.withValues(alpha: 0.72),
                      AppColors.brandDark.withValues(alpha: 0),
                    ],
                  ),
                ),
              ),
            if (lines.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.md + AppSpacing.xs,
                  AppSpacing.md,
                  AppSpacing.md + AppSpacing.xs,
                  AppSpacing.xl,
                ),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.end,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    for (final String line in lines)
                      Text(
                        line,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.headlineSmall
                            ?.copyWith(
                              color: Colors.white,
                              fontWeight: FontWeight.w800,
                            ),
                      ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// A row of dots for a pager; the active one stretches into a pill.
class PagerDots extends StatelessWidget {
  const PagerDots({
    super.key,
    required this.count,
    required this.active,
    this.onDark = false,
  });

  final int count;
  final int active;

  /// White dots, for sitting on a photo.
  final bool onDark;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final Color on = onDark ? Colors.white : scheme.primary;
    final Color off = onDark
        ? Colors.white.withValues(alpha: 0.5)
        : scheme.primary.withValues(alpha: 0.25);
    final Duration d = MediaQuery.disableAnimationsOf(context)
        ? Duration.zero
        : AppMotion.medium;
    return ExcludeSemantics(
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: <Widget>[
          for (int i = 0; i < count; i++)
            AnimatedContainer(
              duration: d,
              curve: AppMotion.emphasized,
              width: i == active ? CatalogSizes.dotActive : CatalogSizes.dot,
              height: CatalogSizes.dot,
              margin: const EdgeInsets.symmetric(horizontal: 3),
              decoration: BoxDecoration(
                color: i == active ? on : off,
                borderRadius: BorderRadius.circular(AppRadius.pill),
              ),
            ),
        ],
      ),
    );
  }
}
