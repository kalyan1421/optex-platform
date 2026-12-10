'use client';

import Link from 'next/link';
import Image from 'next/image';
import CarouselShell from './CarouselShell';

/** Local assets and Supabase Storage are on next.config's image allowlist. */
function isOptimizableImage(url) {
  return typeof url === 'string' && /^(\/|https:\/\/[^/]+\.supabase\.(co|in)\/)/.test(url);
}

/**
 * Client-side banner carousel. Receives pre-fetched active banners from the
 * server component wrapper in Hero.jsx.
 *
 * @param {{ banners: import('@optex/api-client').PromoBanner[] }} props
 */
export default function BannerCarousel({ banners }) {
  if (banners.length === 0) return null;

  return (
    <CarouselShell
      label="Offers"
      className="bg-[#1A1A2E]"
      slides={banners.map((b, i) => (
        <div key={b.id} className="absolute inset-0">
          {/* Banner image */}
          <div className="pointer-events-none absolute inset-0">
            <Image
              src={b.image_url}
              alt=""
              fill
              priority={i === 0}
              sizes="100vw"
              // Admin-uploaded banners live in Supabase Storage (an allowed
              // `images.remotePatterns` host); anything else is served as-is
              // rather than failing the optimizer.
              unoptimized={!isOptimizableImage(b.image_url)}
              className="object-cover object-center sm:object-[65%_center] lg:object-right-top"
            />
            {/* Dark overlay for mobile text legibility */}
            <div className="absolute inset-0 bg-black/30 lg:hidden" />
          </div>

          {/* Bottom gradient fade on desktop */}
          <div
            className="pointer-events-none absolute left-0 z-10 hidden h-[276px] w-full lg:block"
            style={{
              top: '497px',
              background: 'linear-gradient(180deg, rgba(255,255,255,0) 0%, #FFFFFF 100%)',
            }}
          />

          {/* Mobile content */}
          <div className="relative z-20 mx-auto flex h-full w-full max-w-[580px] flex-col items-center justify-center gap-8 px-4 pb-24 pt-32 text-center lg:hidden">
            {b.headline && (
              <h1
                className="w-full text-[36px] font-bold uppercase leading-tight text-white drop-shadow-lg"
                style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
              >
                {b.headline.split('\\n').map((line, idx) => (
                  <span key={idx} className="block">
                    {line}
                  </span>
                ))}
              </h1>
            )}
            {b.target_url && (
              <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
                <Link
                  href={b.target_url}
                  className="bg-brand-blue flex items-center justify-center rounded-[36px] px-[20px] py-[10px] font-bold capitalize text-white transition-colors hover:bg-blue-800"
                  style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
                >
                  Shop Now
                </Link>
              </div>
            )}
          </div>

          {/* Desktop content */}
          <div className="pointer-events-none absolute inset-0 mx-auto hidden max-w-[1440px] lg:block">
            <div className="pointer-events-auto absolute left-[100px] top-[207px] z-20 flex w-[523px] flex-col items-start gap-[32px] text-left">
              {b.headline && (
                <div className="flex w-[523px] flex-col gap-[20px]">
                  <h1
                    className="w-full text-left text-[76.67px] font-bold uppercase leading-[0.97] tracking-[-0.01em]"
                    style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
                  >
                    {b.headline.split('\\n').map((line, idx) => (
                      <span
                        key={idx}
                        className={`block ${idx % 2 === 0 ? 'text-[#E53935]' : 'text-[#1A1A2E]'}`}
                      >
                        {line}
                      </span>
                    ))}
                  </h1>
                </div>
              )}
              {b.target_url && (
                <div className="flex h-[43px] items-center gap-[12px]">
                  <Link
                    href={b.target_url}
                    className="bg-brand-blue flex h-[43px] min-w-[135px] items-center justify-center rounded-[36px] px-[20px] py-[10px] transition-colors hover:bg-blue-800"
                  >
                    <span
                      className="whitespace-nowrap text-[18.97px] font-bold capitalize leading-[1.2] tracking-[-0.01em] text-[#FFFFFF]"
                      style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
                    >
                      Shop Now
                    </span>
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      ))}
    />
  );
}
