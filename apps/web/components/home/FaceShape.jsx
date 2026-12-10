import React from 'react';
import Link from 'next/link';

/**
 * Shop by face shape. Each card draws the face outline in code, wearing the
 * frame shape it suits, and links to the shop filtered to that frame shape.
 *
 * Phone audit R18: two cards showed a grey placeholder icon and two hotlinked
 * photos from images.unsplash.com, and every "Shop for …" link pointed at an
 * anchor that does not exist on the page.
 */
const LENSES = {
  rectangle: (
    <>
      <rect x="27" y="57" width="28" height="17" rx="4" />
      <rect x="65" y="57" width="28" height="17" rx="4" />
    </>
  ),
  round: (
    <>
      <circle cx="41" cy="65" r="12" />
      <circle cx="79" cy="65" r="12" />
    </>
  ),
  catEye: (
    <>
      <path d="M26 59 Q41 52 56 57 L54 70 Q41 78 29 70 Z" />
      <path d="M94 59 Q79 52 64 57 L66 70 Q79 78 91 70 Z" />
    </>
  ),
};

const FACES = {
  oval: <ellipse cx="60" cy="72" rx="38" ry="52" />,
  round: <ellipse cx="60" cy="72" rx="47" ry="48" />,
  square: <rect x="14" y="22" width="92" height="100" rx="20" />,
  heart: (
    <path d="M60 126 C41 117 19 93 16 60 C14 35 33 20 60 20 C87 20 106 35 104 60 C101 93 79 117 60 126 Z" />
  ),
};

const SHAPES = [
  {
    id: 'oval',
    title: 'Oval',
    description: 'Balanced proportions. Most frame shapes suit you.',
    lenses: 'rectangle',
    href: '/shop',
    linkText: 'Shop all frames',
  },
  {
    id: 'round',
    title: 'Round',
    description: 'Soft curves. Angular frames add definition.',
    lenses: 'rectangle',
    href: '/shop?shape=Rectangle',
    linkText: 'Shop rectangle frames',
  },
  {
    id: 'square',
    title: 'Square',
    description: 'Strong jawline. Round frames soften the angles.',
    lenses: 'round',
    href: '/shop?shape=Round',
    linkText: 'Shop round frames',
  },
  {
    id: 'heart',
    title: 'Heart',
    description: 'Wide forehead. Cat-eye frames balance a narrower chin.',
    lenses: 'catEye',
    href: '/shop?shape=Cat-Eye',
    linkText: 'Shop cat-eye frames',
  },
];

function FaceIllustration({ face, lenses }) {
  return (
    <svg viewBox="0 0 120 140" className="h-full w-auto" aria-hidden="true">
      <g fill="#FFFFFF" stroke="#2E3192" strokeWidth="2.5">
        {FACES[face]}
      </g>
      <g fill="#E8EAF6" stroke="#1A1A2E" strokeWidth="2.5" strokeLinejoin="round">
        {LENSES[lenses]}
      </g>
      <path d="M55 63 Q60 59 65 63" fill="none" stroke="#1A1A2E" strokeWidth="2.5" />
      <path d="M52 100 Q60 105 68 100" fill="none" stroke="#2E3192" strokeWidth="2" />
    </svg>
  );
}

export default function FaceShape() {
  return (
    <section className="flex w-full flex-col items-center bg-[#F9F9F9] px-4 py-12 sm:px-6 xl:px-[100px] xl:py-[100px]">
      <div className="flex w-full flex-col gap-8 xl:w-[1240px] xl:gap-[60px]">
        <div className="flex flex-col items-center gap-2 xl:gap-[16px]">
          <h2
            className="text-center text-[#000000]"
            style={{
              fontFamily: 'var(--font-poppins), sans-serif',
              fontWeight: 700,
              fontSize: 'clamp(28px, 6vw, 48px)',
              lineHeight: 1.3,
            }}
          >
            Shop by Face Shape
          </h2>
          <p
            className="text-ink-muted max-w-[600px] text-center text-[16px] leading-[24px] xl:text-[18px] xl:leading-[27px]"
            style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
          >
            Not sure which frames suit you best? Start from the shape of your face.
          </p>
        </div>

        <ul className="grid grid-cols-2 gap-3 sm:gap-6 xl:grid-cols-4">
          {SHAPES.map((shape) => (
            <li
              key={shape.id}
              className="border-line flex flex-col overflow-hidden rounded-[20px] border bg-white sm:rounded-[28px]"
            >
              <div className="flex h-[120px] items-center justify-center bg-[#F3F4F6] py-3 sm:h-[200px] xl:h-[240px]">
                <FaceIllustration face={shape.id} lenses={shape.lenses} />
              </div>
              <div className="flex flex-1 flex-col gap-1 p-3 sm:gap-2 sm:p-5">
                <h3
                  className="text-brand-dark text-[16px] font-semibold leading-[22px] sm:text-[20px] sm:leading-[28px]"
                  style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
                >
                  {shape.title}
                </h3>
                <p className="text-ink-muted text-[13px] leading-[19px] sm:text-[14px] sm:leading-[22px]">
                  {shape.description}
                </p>
                <Link
                  href={shape.href}
                  className="text-brand-blue mt-auto flex min-h-[44px] items-center gap-1 pt-1 text-[14px] font-semibold hover:underline"
                  style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
                >
                  {shape.linkText}
                  <span aria-hidden="true">→</span>
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
