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
import '../../../try_on/data/frame_renderer.dart' show frontAsset;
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
enum StoryTone { lilac, night, mint, sun }

/// A portrait bundled with the app, and where a frame sits on its face. All
/// numbers are shares of the photo's own size, measured from its top left.
///
/// The people are generated, not customers; the frames they wear are the
/// shop's own cut-outs, laid on live.
class StoryPhoto {
  const StoryPhoto({
    required this.asset,
    this.darkAsset,
    required this.aspect,
    this.eyes = Offset.zero,
    this.frameWidth = 0,
  });

  final String asset;

  /// The same photo on a backdrop that suits dark mode, where it needs one.
  final String? darkAsset;

  /// Width over height.
  final double aspect;

  /// The point between the eyes.
  final Offset eyes;
  final double frameWidth;

  static const StoryPhoto frames = StoryPhoto(
    asset: 'assets/branding/banner_frames.webp',
    darkAsset: 'assets/branding/banner_frames_dark.webp',
    aspect: 2.4,
    eyes: Offset(0.8991, 0.336),
    frameWidth: 0.1047,
  );
  static const StoryPhoto tryOn = StoryPhoto(
    asset: 'assets/branding/banner_try_on.webp',
    aspect: 0.75,
    eyes: Offset(0.5, 0.439),
    frameWidth: 0.525,
  );
  static const StoryPhoto eyeTest = StoryPhoto(
    asset: 'assets/branding/banner_eye_test.webp',
    aspect: 2.4,
  );
  static const StoryPhoto kids = StoryPhoto(
    asset: 'assets/branding/banner_kids.webp',
    aspect: 2.4,
    eyes: Offset(0.9039, 0.346),
    frameWidth: 0.1,
  );
}

/// A banner the app draws itself: a portrait wearing the shop's own frames, a
/// short headline and one call to action. Used until the owner uploads
/// banners, so Home never opens on an empty slot.
class StorySlide extends HeroSlide {
  const StorySlide({
    required this.kicker,
    required this.title,
    required this.body,
    required this.cta,
    required this.location,
    required this.tone,
    required this.photo,
    this.cutouts = const <String>[],
  });

  final String kicker;
  final String title;
  final String body;
  final String cta;

  /// In-app route the banner opens.
  final String location;
  final StoryTone tone;

  final StoryPhoto photo;

  /// Cut-out URLs of the frames worn in the photo, one after the other.
  final List<String> cutouts;
}

/// Frames whose photo has no maker's print on the lens, so nothing sits over
/// the eyes on a banner. They are worn first; any other frame can follow.
const Set<String> _clearLensSlugs = <String>{
  'full-rim-wayfarer-classic-eyeglasses-black',
  'full-rim-cat-eye-classic-eyeglasses-black-green',
  'full-rim-rectangle-classic-eyeglasses-greyvorin-gj3088-black-silver',
  'full-rim-square-classic-eyeglasses-100108-blue',
};

/// How many frames a banner goes through.
const int _maxWorn = 4;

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

  // Frames of different shapes read as a range, not one style repeated.
  final List<String> varied = <String>[];
  final Set<String> shapes = <String>{};
  final List<Product> clearFirst = <Product>[
    ...cut.where((Product p) => _clearLensSlugs.contains(p.slug)),
    ...cut.where((Product p) => !_clearLensSlugs.contains(p.slug)),
  ];
  for (final Product p in clearFirst) {
    if (shapes.add((p.frameShape ?? p.id).toLowerCase())) {
      varied.add(p.cutoutUrl!);
    }
    if (varied.length == _maxWorn) break;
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
        tone: StoryTone.lilac,
        photo: StoryPhoto.frames,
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
      photo: StoryPhoto.tryOn,
      // Starts on the second frame, so it is not the banner before again.
      cutouts: <String>[...varied.skip(1), ...varied.take(1)],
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
      photo: StoryPhoto.eyeTest,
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
          photo: StoryPhoto.kids,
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
  static const Duration _interval = Duration(seconds: 6);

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
        (current is StorySlide &&
            _ToneStyle.of(
              current.tone,
              Theme.of(context).brightness,
            ).darkBackdrop);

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
              left: AppSpacing.md + AppSpacing.xs,
              bottom: AppSpacing.md,
              child: PagerDots(
                count: count,
                active: _index,
                onDark: lightDots,
                onPale: true,
              ),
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

  factory _ToneStyle.of(StoryTone tone, Brightness brightness) =>
      brightness == Brightness.dark ? _dark(tone) : _light(tone);

  /// Dark mode: the same photos, with warm backdrops and charcoal buttons.
  static _ToneStyle _dark(StoryTone tone) => switch (tone) {
    StoryTone.night => _ToneStyle(
      colors: AppColors.night(Brightness.dark),
      ink: Colors.white,
      ctaBackground: AppColors.darkAccent,
      ctaInk: AppColors.darkOnAccent,
      darkBackdrop: true,
    ),
    _ => _ToneStyle(
      colors: tone == StoryTone.mint
          ? const <Color>[AppColors.tintMint, AppColors.tintMint]
          : const <Color>[AppColors.tintSun, AppColors.tintPeach],
      ink: AppColors.darkBackground,
      ctaBackground: tone == StoryTone.sun
          ? AppColors.brandRed
          : AppColors.darkBackground,
      ctaInk: Colors.white,
      darkBackdrop: false,
    ),
  };

  static _ToneStyle _light(StoryTone tone) => switch (tone) {
    StoryTone.lilac => const _ToneStyle(
      colors: <Color>[AppColors.tintLilac, AppColors.tintSky],
      ink: AppColors.brandDark,
      ctaBackground: AppColors.brandBlue,
      ctaInk: Colors.white,
      darkBackdrop: false,
    ),
    StoryTone.night => const _ToneStyle(
      colors: <Color>[AppColors.campaignNight, AppColors.brandBlue],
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
    final _ToneStyle style = _ToneStyle.of(
      story.tone,
      Theme.of(context).brightness,
    );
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
              final bool viewfinder = story.photo.aspect < 1;
              final double copyWidth = w * (viewfinder ? 0.42 : 0.46);
              return Stack(
                clipBehavior: Clip.hardEdge,
                children: <Widget>[
                  if (viewfinder)
                    Positioned(
                      right: AppSpacing.md + AppSpacing.xs,
                      top: h * 0.12,
                      height: h * 0.76,
                      width: h * 0.76 * story.photo.aspect * 0.86,
                      child: _Viewfinder(story: story),
                    )
                  else
                    // Full height, held to the right: the people stay whole on
                    // a tablet and the plain left side makes room for words.
                    Positioned(
                      right: 0,
                      top: 0,
                      height: h,
                      width: h * story.photo.aspect,
                      child: _WornPhoto(story: story),
                    ),
                  Positioned(
                    left: AppSpacing.md + AppSpacing.xs,
                    top: AppSpacing.lg,
                    bottom: AppSpacing.xl + AppSpacing.sm,
                    width: copyWidth,
                    child: Align(
                      alignment: Alignment.centerLeft,
                      // Very large text shrinks to fit rather than running
                      // off the banner.
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        alignment: Alignment.centerLeft,
                        child: ConstrainedBox(
                          constraints: BoxConstraints(maxWidth: copyWidth),
                          child: _StoryCopy(story: story, style: style),
                        ),
                      ),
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

class _StoryCopy extends StatelessWidget {
  const _StoryCopy({required this.story, required this.style});

  final StorySlide story;
  final _ToneStyle style;

  @override
  Widget build(BuildContext context) {
    final TextTheme text = Theme.of(context).textTheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        _Kicker(text: story.kicker, ink: style.ink),
        const SizedBox(height: AppSpacing.sm),
        Text(
          story.title,
          style: text.headlineMedium?.copyWith(
            color: style.ink,
            fontWeight: FontWeight.w800,
            height: 1.08,
            letterSpacing: -0.5,
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        Text(
          story.body,
          style: text.bodyMedium?.copyWith(
            color: style.ink.withValues(alpha: 0.82),
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: _CtaPill(
            label: story.cta,
            background: style.ctaBackground,
            ink: style.ctaInk,
          ),
        ),
      ],
    );
  }
}

/// The try-on banner's picture: a face in a camera viewfinder.
class _Viewfinder extends StatelessWidget {
  const _Viewfinder({required this.story});

  final StorySlide story;

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(AppRadius.lg),
      border: Border.all(
        color: Colors.white.withValues(alpha: 0.9),
        width: 3,
        strokeAlign: BorderSide.strokeAlignOutside,
      ),
    ),
    child: ClipRRect(
      borderRadius: BorderRadius.circular(AppRadius.lg),
      child: LayoutBuilder(
        builder: (BuildContext context, BoxConstraints box) => Stack(
          children: <Widget>[
            Positioned.fill(
              child: OverflowBox(
                maxWidth: box.maxHeight * story.photo.aspect,
                child: _WornPhoto(story: story),
              ),
            ),
            const Positioned.fill(
              child: Padding(
                padding: EdgeInsets.all(AppSpacing.md),
                child: CustomPaint(painter: _CornerMarks()),
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

/// Four camera-style corner marks.
class _CornerMarks extends CustomPainter {
  const _CornerMarks();

  static const double _arm = 20;

  @override
  void paint(Canvas canvas, Size size) {
    final Paint paint = Paint()
      ..color = Colors.white
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeWidth = 3;
    for (final (double x, double dx) in <(double, double)>[
      (0, _arm),
      (size.width, -_arm),
    ]) {
      for (final (double y, double dy) in <(double, double)>[
        (0, _arm),
        (size.height, -_arm),
      ]) {
        canvas.drawPath(
          Path()
            ..moveTo(x + dx, y)
            ..lineTo(x, y)
            ..lineTo(x, y + dy),
          paint,
        );
      }
    }
  }

  @override
  bool shouldRepaint(_CornerMarks oldDelegate) => false;
}

/// A portrait wearing the slide's frames, one after the other. All frames are
/// laid out from the start, so each is loaded before its turn comes; with
/// reduced motion on, the first one stays.
class _WornPhoto extends StatefulWidget {
  const _WornPhoto({required this.story});

  final StorySlide story;

  @override
  State<_WornPhoto> createState() => _WornPhotoState();
}

class _WornPhotoState extends State<_WornPhoto> {
  static const Duration _each = Duration(milliseconds: 1800);

  Timer? _timer;
  int _worn = 0;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _timer?.cancel();
    _timer = null;
    if (MediaQuery.disableAnimationsOf(context)) {
      _worn = 0;
      return;
    }
    if (widget.story.cutouts.length < 2) return;
    _timer = Timer.periodic(_each, (_) {
      if (mounted) setState(() => _worn++);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  /// The clean front view the try-on draws, with nothing over the eyes. A
  /// frame the app has none for shows its cut-out from the shop.
  Widget _glasses(String url) {
    final List<String> path = Uri.parse(url).pathSegments;
    final String slug = path.length < 2 ? '' : path[path.length - 2];
    return Image.asset(
      frontAsset(slug),
      fit: BoxFit.contain,
      errorBuilder: (_, _, _) => FrameCutout(url: url),
    );
  }

  @override
  Widget build(BuildContext context) {
    final StoryPhoto photo = widget.story.photo;
    final List<String> cuts = widget.story.cutouts;
    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints box) {
        final double w = box.maxWidth;
        final double h = box.maxHeight;
        final double frame = w * photo.frameWidth;
        return Stack(
          fit: StackFit.expand,
          children: <Widget>[
            Image.asset(
              Theme.of(context).brightness == Brightness.dark
                  ? photo.darkAsset ?? photo.asset
                  : photo.asset,
              fit: BoxFit.cover,
            ),
            for (final (int i, String url) in cuts.indexed)
              Positioned(
                // A square around the eyes; the cut-out centres itself in it.
                left: w * photo.eyes.dx - frame / 2,
                top: h * photo.eyes.dy - frame / 2,
                width: frame,
                height: frame,
                child: AnimatedOpacity(
                  opacity: i == _worn % cuts.length ? 1 : 0,
                  duration: AppMotion.medium,
                  child: _glasses(url),
                ),
              ),
          ],
        );
      },
    );
  }
}

class _Kicker extends StatelessWidget {
  const _Kicker({required this.text, required this.ink});

  final String text;
  final Color ink;

  @override
  Widget build(BuildContext context) => Text(
    text.toUpperCase(),
    style: Theme.of(context).textTheme.labelSmall?.copyWith(
      color: ink.withValues(alpha: 0.82),
      fontWeight: FontWeight.w800,
      letterSpacing: 1.2,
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
                      AppColors.darkBackground.withValues(alpha: 0.72),
                      AppColors.darkBackground.withValues(alpha: 0),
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
    this.onPale = false,
  });

  final int count;
  final int active;

  /// On a pale banner, where dark mode's gold would vanish.
  final bool onPale;

  /// White dots, for sitting on a photo.
  final bool onDark;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final Color ink = onPale && scheme.brightness == Brightness.dark
        ? AppColors.darkBackground
        : scheme.primary;
    final Color on = onDark ? Colors.white : ink;
    final Color off = onDark
        ? Colors.white.withValues(alpha: 0.5)
        : ink.withValues(alpha: 0.25);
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
