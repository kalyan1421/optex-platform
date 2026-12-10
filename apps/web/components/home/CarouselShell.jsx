'use client';

import { useState, useEffect, useCallback, useRef } from 'react';

const AUTO_PLAY_INTERVAL = 5000; // ms

const ChevronLeft = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-5 w-5">
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
  </svg>
);

const ChevronRight = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-5 w-5">
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
  </svg>
);

/**
 * The full-width Home carousel: one slide on screen at a time, cross-faded,
 * with arrows, dots and auto-play. It pauses while the pointer or keyboard
 * focus is inside and does not move at all for reduced motion.
 *
 * Slides are plain React nodes, so a Server Component can render them and
 * hand them over: admin banners (BannerCarousel) and the built-in stories
 * (Hero, when no banner is uploaded) share this one shell.
 *
 * @param {{ slides: import('react').ReactNode[], label?: string, className?: string }} props
 */
export default function CarouselShell({ slides, label = 'Highlights', className = '' }) {
  const [current, setCurrent] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const timerRef = useRef(null);
  const touchStartX = useRef(null);

  const total = slides.length;

  const goTo = useCallback(
    (index) => {
      setCurrent(((index % total) + total) % total);
    },
    [total],
  );

  const next = useCallback(() => goTo(current + 1), [current, goTo]);
  const prev = useCallback(() => goTo(current - 1), [current, goTo]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    if (total <= 1 || paused || reducedMotion) return;
    timerRef.current = setInterval(next, AUTO_PLAY_INTERVAL);
    return () => clearInterval(timerRef.current);
  }, [total, paused, next, reducedMotion]);

  if (total === 0) return null;

  return (
    <section
      aria-roledescription="carousel"
      aria-label={label}
      className={`relative h-[640px] w-full overflow-hidden sm:h-[700px] lg:h-[773px] ${className}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        // A horizontal swipe of 40px or more turns the slide; arrows are
        // hidden on phones, where they would sit over the text.
        const start = touchStartX.current;
        touchStartX.current = null;
        const end = e.changedTouches[0]?.clientX;
        if (start == null || end == null || Math.abs(end - start) < 40) return;
        if (end < start) next();
        else prev();
      }}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setPaused(false);
      }}
    >
      {slides.map((slide, i) => (
        <div
          key={i}
          role="group"
          aria-roledescription="slide"
          aria-label={`${i + 1} of ${total}`}
          aria-hidden={i !== current}
          inert={i !== current ? true : undefined}
          className={`absolute inset-0 transition-opacity duration-700 ease-in-out ${
            i === current ? 'z-10 opacity-100' : 'z-0 opacity-0'
          }`}
        >
          {slide}
        </div>
      ))}

      {total > 1 && (
        <>
          <button
            type="button"
            onClick={prev}
            aria-label="Previous slide"
            className="absolute left-4 top-1/2 z-30 hidden -translate-y-1/2 rounded-full bg-white/80 p-2 shadow-md transition-all hover:bg-white hover:shadow-lg sm:block lg:left-8"
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            onClick={next}
            aria-label="Next slide"
            className="absolute right-4 top-1/2 z-30 hidden -translate-y-1/2 rounded-full bg-white/80 p-2 shadow-md transition-all hover:bg-white hover:shadow-lg sm:block lg:right-8"
          >
            <ChevronRight />
          </button>
          <div className="absolute bottom-5 left-1/2 z-30 flex -translate-x-1/2 gap-2">
            {slides.map((_, i) => (
              <button
                type="button"
                key={i}
                onClick={() => goTo(i)}
                aria-label={`Go to slide ${i + 1}`}
                aria-current={i === current ? 'true' : undefined}
                className={`rounded-full border border-black/10 transition-all duration-300 ${
                  i === current ? 'bg-brand-blue h-3 w-7' : 'h-3 w-3 bg-white/80 hover:bg-white'
                }`}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
