import React from 'react';
import { publicApi, readForStaticPage } from '@/lib/api-server';
import { getTryOnAsset } from '@/lib/tryon';
import BannerCarousel from './BannerCarousel';
import CarouselShell from './CarouselShell';
import { EyeTestStory, FramesStory, PhotoStory, TryOnStory } from './HomeStories';

/** Enough of the catalogue to find three different shapes with cut-outs. */
const SAMPLE_SIZE = 48;

/**
 * Up to [max] frames with a try-on cut-out, one per frame shape first, so the
 * slide shows different outlines rather than three rectangles.
 */
function pickFrames(products, max) {
  const withCutout = products
    .map((p) => ({ product: p, asset: getTryOnAsset(p.slug) }))
    .filter((x) => x.asset);
  const picked = [];
  const shapes = new Set();
  for (const x of withCutout) {
    const shape = (x.product.frame_shape || '').toLowerCase();
    if (shapes.has(shape)) continue;
    shapes.add(shape);
    picked.push(x);
    if (picked.length === max) break;
  }
  for (const x of withCutout) {
    if (picked.length === max) break;
    if (!picked.includes(x)) picked.push(x);
  }
  return picked.map(({ product, asset }) => ({
    slug: product.slug,
    name: product.name,
    src: asset.src,
  }));
}

/**
 * Server Component — the Home hero carousel.
 *
 * Banners uploaded in admin (Promotions) fill it when there are any. With
 * none, it shows Optex's built-in stories (HomeStories.jsx): the photo hero,
 * frames, live try-on and the eye test. Both read through ISR (60 s).
 */
export default async function Hero() {
  const api = publicApi({ revalidate: 60, tags: ['promo-banners', 'catalogue'] });
  const banners = await readForStaticPage(
    'home:Hero',
    () => api.promotions.listActiveBanners(),
    [],
  );

  if (banners.length > 0) {
    return <BannerCarousel banners={banners} />;
  }

  // Sorted by price, so the first item is the lowest price in the whole
  // catalogue and `total` counts every active frame: the "from" figure is
  // true however large the catalogue grows.
  const { items, total } = await readForStaticPage(
    'home:HeroFrames',
    () => api.catalog.listProducts({ sort: 'price_asc', limit: SAMPLE_SIZE }),
    { items: [], total: 0 },
  );
  const frames = pickFrames(items, 3);
  const lowest = Number(items[0]?.price_kes);
  const fromPrice = Number.isFinite(lowest) && lowest > 0 ? lowest : null;

  const slides = [
    <PhotoStory key="photo" />,
    <FramesStory key="frames" frames={frames} count={total} fromPrice={fromPrice} />,
    <TryOnStory key="try-on" frame={frames[1] ?? frames[0]} />,
    <EyeTestStory key="eye-test" />,
  ];

  return <CarouselShell label="Highlights" className="bg-white" slides={slides} />;
}
