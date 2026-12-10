import Image from 'next/image';
import Link from 'next/link';
import { tryOnHref } from '@/lib/tryon';

/**
 * Built-in Home slides, shown in the hero carousel while no banner is
 * uploaded in admin (Promotions). Laid out like a retail campaign carousel:
 * one full-width story per slide, a short headline, one action. Everything
 * here is drawn in code from Optex's own catalogue (frame cut-outs from
 * `lib/tryon-manifest.json`); no outside artwork.
 *
 * Rules, matching the app's built-in banners (`banner_carousel.dart`):
 * a price appears only when it is the true lowest catalogue price, and the
 * eye test is never called free. It is paid at the branch (owner,
 * 2026-12-10).
 */

const poppins = { fontFamily: 'var(--font-poppins), sans-serif' };
const montserrat = { fontFamily: 'var(--font-montserrat), sans-serif' };

/** Text column shared by the drawn slides. */
function StoryText({ kicker, title, body, cta, href, accent }) {
  return (
    <div className="flex w-full max-w-[520px] flex-col items-center gap-4 text-center lg:max-w-[430px] lg:items-start lg:gap-6 lg:text-left xl:max-w-[520px]">
      <span
        className={`rounded-full px-3 py-1 text-[12px] font-bold uppercase tracking-[0.12em] ${accent}`}
        style={poppins}
      >
        {kicker}
      </span>
      <h2
        className="text-brand-dark text-[34px] font-bold uppercase leading-[1.02] tracking-[-0.01em] sm:text-[44px] lg:text-[46px] xl:text-[64px]"
        style={poppins}
      >
        {title.map((line) => (
          <span key={line} className="block">
            {line}
          </span>
        ))}
      </h2>
      <p className="text-[15px] leading-[1.4] text-[#3B3B4F] lg:text-[20px]" style={montserrat}>
        {body}
      </p>
      <Link
        href={href}
        className="bg-brand-blue flex h-[43px] items-center justify-center rounded-[36px] px-6 text-[16px] font-bold text-white transition-colors hover:bg-blue-800 lg:text-[18px]"
        style={poppins}
      >
        {cta}
      </Link>
    </div>
  );
}

/** Slide frame: tinted background, text left and picture right on desktop. */
function Story({ background, text, visual }) {
  return (
    <div className={`absolute inset-0 ${background}`}>
      <div className="site-container mx-auto flex h-full max-w-[1440px] flex-col items-center justify-start gap-6 px-6 pb-16 pt-[150px] sm:pt-[160px] lg:flex-row lg:justify-between lg:gap-10 lg:px-[100px] lg:pb-0 lg:pt-[60px]">
        {text}
        <div className="relative flex w-full max-w-[560px] flex-1 items-center justify-center lg:h-full lg:max-w-[620px]">
          {visual}
        </div>
      </div>
    </div>
  );
}

/** A frame cut-out on a white plate. */
function FramePlate({ frame, className = '', sizes }) {
  return (
    <div
      className={`absolute flex items-center justify-center rounded-[28px] bg-white shadow-[0_18px_40px_-18px_rgba(26,26,46,0.35)] ${className}`}
    >
      <div className="relative h-[62%] w-[82%]">
        <Image src={frame.src} alt={frame.name} fill sizes={sizes} className="object-contain" />
      </div>
    </div>
  );
}

/** Slide 1: the photo hero the site has always opened on. */
export function PhotoStory() {
  return (
    <div className="absolute inset-0 bg-[#FFFFFF]">
      {/* A real <Image> rather than a CSS background: this is the page's
          largest paint, and a CSS background is neither preloaded nor
          resized. */}
      <div className="pointer-events-none absolute right-0 top-0 z-0 h-full w-full lg:left-[300px] lg:top-[11px] lg:h-[762px] lg:w-[1143px]">
        <Image
          src="/images/home-banner.webp"
          alt=""
          fill
          priority
          sizes="(min-width: 1024px) 1143px, 100vw"
          className="object-cover object-center sm:object-[65%_center] lg:object-right-top"
        />
        <div className="absolute inset-0 z-0 bg-black/20 lg:hidden" />
      </div>

      <div
        className="pointer-events-none absolute left-0 z-10 hidden h-[276px] w-full lg:block"
        style={{
          top: '497px',
          background: 'linear-gradient(180deg, rgba(255, 255, 255, 0) 0%, #FFFFFF 100%)',
        }}
      />

      {/* Phone and tablet */}
      <div className="relative z-20 mx-auto flex h-full w-full max-w-[580px] flex-col items-center justify-center gap-[32px] px-4 pb-16 pt-32 text-center lg:hidden">
        <div className="flex flex-col gap-6">
          <h1
            className="w-full text-[36px] font-bold uppercase text-white drop-shadow-md"
            style={poppins}
          >
            <span className="block">See Better.</span>
            <span className="block">Look Better.</span>
          </h1>
          <p className="text-center font-normal text-white" style={montserrat}>
            Precision eyewear designed for clarity, comfort, and confidence.
          </p>
        </div>
        <div className="flex w-full flex-col gap-3 sm:flex-row sm:justify-center">
          <Link
            href="/shop"
            className="bg-brand-blue flex items-center justify-center rounded-[36px] px-[20px] py-[10px] transition-colors hover:bg-blue-800"
          >
            <span className="font-bold capitalize text-white" style={poppins}>
              Shop Now
            </span>
          </Link>
          <Link
            href="/category/eyeglasses"
            className="group flex items-center justify-center rounded-[36px] border-[1.25px] border-[#E53935] bg-transparent px-[20px] py-[10px] transition-colors hover:bg-[#E53935]"
          >
            <span
              className="font-bold capitalize text-[#E53935] transition-colors group-hover:text-white"
              style={poppins}
            >
              Explore Collection
            </span>
          </Link>
        </div>
      </div>

      {/* Desktop */}
      <div className="pointer-events-none absolute inset-0 mx-auto hidden max-w-[1440px] lg:block">
        <div className="pointer-events-auto absolute left-[100px] top-[207px] z-20 flex w-[523px] flex-col items-start gap-[32px] text-left">
          <div className="flex w-[523px] flex-col gap-[20px]">
            <h1
              className="w-full text-left text-[76.67px] font-bold uppercase leading-[0.97] tracking-[-0.01em]"
              style={poppins}
            >
              <span className="block whitespace-nowrap text-[#E53935]">See Better.</span>
              <span className="block whitespace-nowrap text-[#1A1A2E]">Look Better.</span>
            </h1>
            <p
              className="w-[523px] text-left text-[20px] leading-[1.2] tracking-[-0.01em] text-[#1A1A2E]"
              style={montserrat}
            >
              Precision eyewear designed for clarity, comfort, and confidence.
            </p>
          </div>
          <div className="flex h-[43px] w-[359px] items-center gap-[12px]">
            <Link
              href="/shop"
              className="bg-brand-blue flex h-[43px] w-[135px] items-center justify-center rounded-[36px] px-[20px] py-[10px] transition-colors hover:bg-blue-800"
            >
              <span
                className="whitespace-nowrap text-[18.97px] font-bold capitalize leading-[1.2] tracking-[-0.01em] text-[#FFFFFF]"
                style={poppins}
              >
                Shop Now
              </span>
            </Link>
            <Link
              href="/category/eyeglasses"
              className="group flex h-[43px] w-[212px] items-center justify-center rounded-[36px] border-[1.25px] border-[#E53935] bg-transparent px-[20px] py-[10px] transition-colors hover:bg-[#E53935]"
            >
              <span
                className="whitespace-nowrap text-[18.97px] font-bold capitalize leading-[1.2] tracking-[-0.01em] text-[#E53935] transition-colors group-hover:text-white"
                style={poppins}
              >
                Explore Collection
              </span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Frames: up to three cut-outs of different shapes, the style count and the
 * lowest price in the catalogue.
 *
 * @param {{ frames: {slug: string, name: string, src: string}[], count: number, fromPrice: number | null }} props
 */
export function FramesStory({ frames, count, fromPrice }) {
  const body =
    count > 0 && fromPrice
      ? `${count} styles, from KES ${fromPrice.toLocaleString('en-KE')}. Pick yours online or at a branch.`
      : 'Classic, bold and lightweight frames. Pick yours online or at a branch.';
  const sizes = '(min-width: 1024px) 300px, 45vw';
  return (
    <Story
      background="bg-[#EEF1FB]"
      text={
        <StoryText
          kicker="Eyeglasses"
          title={['Frames for', 'every face']}
          body={body}
          cta="Shop frames"
          href="/category/eyeglasses"
          accent="bg-white text-brand-blue"
        />
      }
      visual={
        <div className="relative h-[190px] w-full sm:h-[260px] lg:h-[400px] xl:h-[460px]">
          <div className="bg-brand-blue/10 absolute left-1/2 top-1/2 h-[180px] w-[180px] -translate-x-1/2 -translate-y-1/2 rounded-full sm:h-[240px] sm:w-[240px] lg:h-[360px] lg:w-[360px] xl:h-[420px] xl:w-[420px]" />
          {frames[0] && (
            <FramePlate
              frame={frames[0]}
              sizes={sizes}
              className="left-[2%] top-[6%] h-[46%] w-[54%] -rotate-6"
            />
          )}
          {frames[1] && (
            <FramePlate
              frame={frames[1]}
              sizes={sizes}
              className="right-[2%] top-[22%] h-[46%] w-[54%] rotate-3"
            />
          )}
          {frames[2] && (
            <FramePlate
              frame={frames[2]}
              sizes={sizes}
              className="bottom-[2%] left-[20%] h-[42%] w-[50%] -rotate-2"
            />
          )}
        </div>
      }
    />
  );
}

/** Try-on: one frame inside a camera viewfinder. */
export function TryOnStory({ frame }) {
  return (
    <Story
      background="bg-[#FDF1F0]"
      text={
        <StoryText
          kicker="Live try-on"
          title={['See it on you', 'before you buy']}
          body="Turn on your camera and swipe through frames. Nothing is uploaded."
          cta="Try on now"
          href={tryOnHref(frame?.slug)}
          accent="bg-white text-[#C1272D]"
        />
      }
      visual={
        <div className="relative h-[190px] w-[290px] sm:h-[260px] sm:w-[360px] lg:h-[340px] lg:w-[460px] xl:h-[400px] xl:w-[540px]">
          <div className="absolute inset-0 rounded-[32px] bg-white/70" />
          {/* Viewfinder corners */}
          <span className="absolute left-4 top-4 h-10 w-10 rounded-tl-[14px] border-l-4 border-t-4 border-[#C1272D]" />
          <span className="absolute right-4 top-4 h-10 w-10 rounded-tr-[14px] border-r-4 border-t-4 border-[#C1272D]" />
          <span className="absolute bottom-4 left-4 h-10 w-10 rounded-bl-[14px] border-b-4 border-l-4 border-[#C1272D]" />
          <span className="absolute bottom-4 right-4 h-10 w-10 rounded-br-[14px] border-b-4 border-r-4 border-[#C1272D]" />
          <span
            className="absolute left-1/2 top-6 -translate-x-1/2 rounded-full bg-[#C1272D] px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-white"
            style={poppins}
          >
            Live
          </span>
          {frame && (
            <div className="absolute inset-x-[14%] top-1/2 h-[40%] -translate-y-1/2">
              <Image
                src={frame.src}
                alt={frame.name}
                fill
                sizes="(min-width: 1024px) 400px, 60vw"
                className="object-contain"
              />
            </div>
          )}
        </div>
      }
    />
  );
}

const CHART_ROWS = [
  { letters: 'E', size: 'text-[40px] sm:text-[52px] lg:text-[84px]' },
  { letters: 'F P', size: 'text-[28px] sm:text-[36px] lg:text-[56px]' },
  { letters: 'T O Z', size: 'text-[20px] sm:text-[25px] lg:text-[38px]' },
  { letters: 'L P E D', size: 'text-[14px] sm:text-[17px] lg:text-[26px]' },
  { letters: 'P E C F D', size: 'text-[10px] sm:text-[12px] lg:text-[18px]' },
];

/** Eye test: a letter chart drawn in code, and how the test is paid. */
export function EyeTestStory() {
  return (
    <Story
      background="bg-[#F1F5F9]"
      text={
        <StoryText
          kicker="Eye care"
          title={['Eye tests', 'near you']}
          body="Book a time online in a minute. The eye test is paid at the branch on the day."
          cta="Book an eye test"
          href="/appointments"
          accent="bg-white text-brand-blue"
        />
      }
      visual={
        <div className="relative flex h-[180px] w-[220px] flex-col items-center justify-center gap-1 rounded-[28px] bg-white shadow-[0_18px_40px_-18px_rgba(26,26,46,0.35)] sm:h-[250px] lg:h-[400px] lg:w-[330px] lg:gap-3 xl:h-[460px] xl:w-[360px]">
          <div
            aria-hidden="true"
            className="mt-6 flex flex-col items-center gap-1 lg:mt-8 lg:gap-3"
          >
            {CHART_ROWS.map((row) => (
              <span
                key={row.letters}
                className={`text-brand-dark font-bold leading-none tracking-[0.18em] ${row.size}`}
                style={poppins}
              >
                {row.letters}
              </span>
            ))}
          </div>
          <span
            className="bg-brand-blue absolute left-1/2 top-3 -translate-x-1/2 whitespace-nowrap rounded-full px-4 py-1.5 text-[11px] font-bold text-white lg:top-5 lg:text-[12px]"
            style={poppins}
          >
            Pay at the branch
          </span>
        </div>
      }
    />
  );
}
