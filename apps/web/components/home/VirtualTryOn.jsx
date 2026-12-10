import React from 'react';
import Image from 'next/image';

export default function VirtualTryOn() {
  return (
    <section className="flex w-full flex-col items-center bg-[#FFFFFF] px-6 xl:px-[100px]">
      <div
        className="relative flex flex-col items-center overflow-hidden bg-[#222D87] xl:h-[504px] xl:w-[1240px] xl:flex-row xl:justify-start"
        style={{ borderRadius: '32px' }}
      >
        {/* Left Content */}
        <div className="z-20 flex flex-col p-8 xl:ml-[60px] xl:h-[384px] xl:w-[512px] xl:gap-[32px] xl:p-0">
          <div className="flex flex-col xl:h-[288px] xl:w-[512px] xl:gap-[24px]">
            {/* Teaser for /try-on (SOW Phase 3). */}
            <span
              className="mb-3 inline-flex w-fit items-center rounded-full bg-white/15 px-4 py-1.5 text-[13px] font-semibold uppercase tracking-wider text-white xl:mb-0"
              style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
            >
              Virtual try-on · New
            </span>
            <h2
              className="capitalize text-[#FFFFFF]"
              style={{
                fontFamily: 'var(--font-poppins), sans-serif',
                fontWeight: 700,
                fontSize: 'clamp(34px, 7vw, 60px)',
                lineHeight: 1.2,
                letterSpacing: '-0.6px',
              }}
            >
              Try Before You
              <br className="hidden xl:block" />
              Choose
            </h2>
            <p
              className="xl:h-[120px] xl:w-[500px]"
              style={{
                fontFamily: 'var(--font-montserrat), sans-serif',
                fontWeight: 400,
                fontSize: 'clamp(15px, 3.5vw, 20px)',
                lineHeight: 1.5,
                color: 'rgba(255, 255, 255, 0.8)',
              }}
            >
              See our frames on your face, live from your camera or a photo. Processed on your
              device, nothing is uploaded. Then book an eye test for a professional fitting.
            </p>
          </div>

          {/* A plain <a>: /try-on needs a full page load for its camera policy. */}
          <a
            href="/try-on"
            className="flex items-center justify-center bg-[#FFFFFF] px-6 py-2 transition-colors hover:bg-gray-100 xl:h-[64px] xl:w-fit xl:px-8"
            style={{ borderRadius: '32px' }}
          >
            <span
              className="text-center capitalize text-[#222D87]"
              style={{
                fontFamily: 'var(--font-poppins), sans-serif',
                fontWeight: 600,
                fontSize: '24px',
                lineHeight: '36px',
                letterSpacing: '-0.24px',
              }}
            >
              Try On Frames
            </span>
          </a>
        </div>

        {/* Right Image */}
        <div className="relative z-10 flex w-full items-center justify-center p-6 xl:absolute xl:right-0 xl:top-[18.5px] xl:w-auto xl:p-0">
          <Image
            src="/images/virtual-try-on.webp"
            alt="Virtual try-on preview"
            width={697}
            height={467}
            sizes="(min-width: 1280px) 697px, 100vw"
            className="h-auto w-full object-cover xl:h-[467px] xl:w-[697px]"
            style={{ borderRadius: '24px' }}
          />
        </div>

        {/* Background Glows for depth */}
        <div className="pointer-events-none absolute right-0 top-0 -z-0 h-[800px] w-[800px] -translate-y-1/3 translate-x-1/3 transform rounded-full bg-white opacity-5 blur-[120px]"></div>
      </div>
    </section>
  );
}
