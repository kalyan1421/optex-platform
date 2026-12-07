import React from 'react';
import Image from 'next/image';
import Link from 'next/link';

export default function VirtualTryOn() {
  return (
    <section className="flex w-full flex-col items-center bg-[#FFFFFF] px-6 lg:px-[100px]">
      <div
        className="relative flex flex-col items-center overflow-hidden bg-[#222D87] lg:h-[504px] lg:w-[1240px] lg:flex-row lg:justify-start"
        style={{ borderRadius: '32px' }}
      >
        {/* Left Content */}
        <div className="z-20 flex flex-col p-8 lg:ml-[60px] lg:h-[384px] lg:w-[512px] lg:gap-[32px] lg:p-0">
          <div className="flex flex-col lg:h-[288px] lg:w-[512px] lg:gap-[24px]">
            {/* The virtual try-on itself is Phase 3 of the SOW and not built yet,
                so this section says so rather than implying it exists. */}
            <span
              className="mb-3 inline-flex w-fit items-center rounded-full bg-white/15 px-4 py-1.5 text-[13px] font-semibold uppercase tracking-wider text-white lg:mb-0"
              style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
            >
              Virtual try-on · Coming soon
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
              <br className="hidden lg:block" />
              Choose
            </h2>
            <p
              className="lg:h-[120px] lg:w-[500px]"
              style={{
                fontFamily: 'var(--font-montserrat), sans-serif',
                fontWeight: 400,
                fontSize: 'clamp(15px, 3.5vw, 20px)',
                lineHeight: 1.5,
                color: 'rgba(255, 255, 255, 0.8)',
              }}
            >
              Virtual try-on is coming soon. Until then, explore frame styles online, then book an
              eye test for professional fitting and guidance in branch.
            </p>
          </div>

          <Link
            href="/shop"
            className="flex items-center justify-center bg-[#FFFFFF] transition-colors hover:bg-gray-100 lg:h-[64px] lg:w-[159.31px]"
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
              Explore Frames
            </span>
          </Link>
        </div>

        {/* Right Image */}
        <div className="relative z-10 flex w-full items-center justify-center p-6 lg:absolute lg:right-0 lg:top-[18.5px] lg:w-auto lg:p-0">
          <Image
            src="/images/virtual-try-on.webp"
            alt="Preview of the upcoming virtual try-on"
            width={697}
            height={467}
            sizes="(min-width: 1024px) 697px, 100vw"
            className="h-auto w-full object-cover lg:h-[467px] lg:w-[697px]"
            style={{ borderRadius: '24px' }}
          />
        </div>

        {/* Background Glows for depth */}
        <div className="pointer-events-none absolute right-0 top-0 -z-0 h-[800px] w-[800px] -translate-y-1/3 translate-x-1/3 transform rounded-full bg-white opacity-5 blur-[120px]"></div>
      </div>
    </section>
  );
}
