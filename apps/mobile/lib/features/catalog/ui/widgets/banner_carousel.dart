import 'dart:async';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../../core/router/routes.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../catalog_strings.dart';
import '../../domain/promo_banner.dart';
import 'catalog_sizes.dart';
import 'product_image.dart';

/// The hero carousel, driven by `GET /banners`: rounded cards inset from the
/// screen edge, with pager dots under them that stretch for the active one.
///
/// Auto-advances, pauses while the customer is touching it, and holds still
/// entirely when the platform asks for reduced motion.
class BannerCarousel extends StatefulWidget {
  const BannerCarousel({super.key, required this.banners});

  final List<PromoBanner> banners;

  @override
  State<BannerCarousel> createState() => _BannerCarouselState();
}

class _BannerCarouselState extends State<BannerCarousel> {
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
  void didUpdateWidget(covariant BannerCarousel oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.banners.length != widget.banners.length) _restartTimer();
  }

  void _restartTimer() {
    _timer?.cancel();
    final bool animationsOff = MediaQuery.disableAnimationsOf(context);
    if (widget.banners.length <= 1 || animationsOff) return;
    _timer = Timer.periodic(_interval, (_) => _advance());
  }

  void _advance() {
    if (_paused || !mounted || !_controller.hasClients) return;
    final int next = (_index + 1) % widget.banners.length;
    _controller.animateToPage(
      next,
      duration: AppMotion.slow,
      curve: AppMotion.emphasized,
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
    final int count = widget.banners.length;
    return Column(
      children: <Widget>[
        SizedBox(
          height: CatalogSizes.hero,
          child: Listener(
            onPointerDown: (_) => _paused = true,
            onPointerUp: (_) => _paused = false,
            onPointerCancel: (_) => _paused = false,
            child: PageView.builder(
              controller: _controller,
              itemCount: count,
              onPageChanged: (int i) => setState(() => _index = i),
              itemBuilder: (BuildContext context, int i) => Padding(
                padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
                child: Semantics(
                  label: CatalogStrings.bannerPosition(i + 1, count),
                  child: _BannerSlide(banner: widget.banners[i]),
                ),
              ),
            ),
          ),
        ),
        if (count > 1) ...<Widget>[
          const SizedBox(height: AppSpacing.sm + AppSpacing.xs),
          PagerDots(count: count, active: _index),
        ],
      ],
    );
  }
}

class _BannerSlide extends StatelessWidget {
  const _BannerSlide({required this.banner});

  final PromoBanner banner;

  void _open(BuildContext context) {
    final String? target = banner.targetUrl?.trim();
    if (target == null || target.isEmpty) return;

    // A server-supplied in-app path. Unknown paths land on the router's own
    // "Page not found" screen, which is the correct outcome for a banner that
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

    return PressScale(
      scale: 0.985,
      child: GestureDetector(
        onTap: () => _open(context),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(AppRadius.lg),
          child: Stack(
            fit: StackFit.expand,
            children: <Widget>[
              ProductImage(url: banner.imageUrl, fit: BoxFit.cover, padding: 0),
              // A scrim, because banner artwork is arbitrary and white
              // headline text over a pale photo is unreadable.
              if (lines.isNotEmpty)
                DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.bottomLeft,
                      end: Alignment.topRight,
                      colors: <Color>[
                        AppColors.brandDark.withValues(alpha: 0.72),
                        AppColors.brandDark.withValues(alpha: 0.08),
                      ],
                    ),
                  ),
                ),
              if (lines.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.end,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      for (final String line in lines)
                        Text(
                          line,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.titleLarge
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
        : scheme.outlineVariant;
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

/// What the home screen shows when there are no active banners: a branded
/// card with a way into the shop. An empty state reading "no promotions" at
/// the top of a shopping app tells the customer nothing they wanted to know.
class HeroFallback extends StatelessWidget {
  const HeroFallback({super.key});

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
      child: Container(
        constraints: const BoxConstraints(minHeight: CatalogSizes.hero),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(AppRadius.lg),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: <Color>[AppColors.brandBlue, AppColors.brandDark],
          ),
        ),
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(
              CatalogStrings.heroHeadline,
              style: theme.textTheme.titleLarge?.copyWith(
                color: Colors.white,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: AppSpacing.sm),
            Text(
              CatalogStrings.heroSubtitle,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: Colors.white.withValues(alpha: 0.88),
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            FilledButton(
              onPressed: () => context.push(Routes.shop),
              style: FilledButton.styleFrom(
                backgroundColor: Colors.white,
                foregroundColor: AppColors.brandBlue,
                minimumSize: const Size(0, AppSpacing.minTapTarget),
              ),
              child: const Text(CatalogStrings.heroCta),
            ),
          ],
        ),
      ),
    );
  }
}
