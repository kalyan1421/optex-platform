import Image from 'next/image';
import Link from 'next/link';
import React from 'react';
import CookieSettingsLink from '@/components/consent/CookieSettingsLink';

/** Footer columns — every entry is a real page. */
const COLUMNS = [
  {
    title: 'Shop',
    links: [
      { label: 'Eyeglasses', href: '/category/eyeglasses' },
      { label: 'Sunglasses', href: '/category/sunglasses' },
      { label: 'Computer Glasses', href: '/category/computer-glasses' },
      { label: 'Kids Eyewear', href: '/category/kids' },
      { label: 'Wishlist', href: '/wishlist' },
    ],
  },
  {
    title: 'Services',
    links: [
      { label: 'Eye Examination', href: '/eye-care' },
      { label: 'Book Appointment', href: '/appointments' },
      { label: 'Branch Locator', href: '/branch-locator' },
      { label: 'Explore Frames', href: '/shop' },
      { label: 'Virtual Try-On', href: '/try-on' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'About Us', href: '/about' },
      { label: 'Contact Us', href: '/contact' },
      { label: 'Delivery', href: '/delivery' },
      { label: 'Warranty', href: '/warranty' },
    ],
  },
  {
    title: 'Support',
    links: [
      { label: 'FAQs', href: '/faq' },
      { label: 'Returns', href: '/returns' },
      { label: 'Privacy Policy', href: '/privacy' },
      { label: 'Terms of Service', href: '/terms' },
      { label: 'Delete Account', href: '/account-deletion' },
    ],
  },
];

const LINK_LIST_STYLE = {
  gap: '16px',
  fontFamily: 'var(--font-montserrat), sans-serif',
  fontWeight: 400,
  fontSize: '14px',
  lineHeight: '21px',
};

const Footer = () => {
  return (
    <footer className="flex w-full flex-col items-center bg-[#1A1A1A] px-6 lg:px-[100px] lg:pb-[80px] lg:pt-[80px]">
      <div className="flex w-full flex-col lg:w-[1240px]" style={{ gap: '60px' }}>
        {/* ROW 1: Logo, Info & 4 Link Columns (All 6 are direct siblings for perfect spacing) */}
        <div className="flex w-full flex-col items-start justify-between gap-10 lg:h-[259.2px] lg:flex-row lg:gap-0">
          {/* 1. Logo Box */}
          <div
            className="flex flex-shrink-0 items-center justify-center overflow-hidden bg-[#FFFFFF]"
            style={{ width: '279.03px', height: '259.2px', borderRadius: '32px' }}
          >
            <Image
              src="/images/footer-img.webp"
              alt="Optex Opticians"
              width={279}
              height={259}
              sizes="279px"
              className="h-full w-full rounded-[32px] object-cover"
            />
          </div>

          {/* 2. Company Info */}
          <div
            className="flex flex-shrink-0 flex-col"
            style={{ width: '296px', height: '259.2px' }}
          >
            <p
              className="text-white/80"
              style={{
                fontFamily: 'var(--font-montserrat), sans-serif',
                fontWeight: 400,
                fontSize: '14px',
                lineHeight: '22.4px',
                letterSpacing: '-0.14px',
                margin: 0,
                paddingBottom: '24.69px',
              }}
            >
              Precision eyewear designed for clarity, comfort, and confidence. Your partner for eye
              tests, frames and lenses in Kenya.
            </p>

            <div className="flex flex-col gap-4">
              {/* Phone */}
              <div className="flex flex-row items-center gap-3">
                <div className="flex h-[20px] w-[20px] items-center justify-center">
                  <svg
                    width="20"
                    height="17"
                    viewBox="0 0 20 17"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M18.3335 12.4997V14.9997C18.3335 15.4601 17.9606 15.833 17.5002 15.833H15.0002C7.17613 15.833 0.833496 9.49034 0.833496 1.66634C0.833496 1.20611 1.2066 0.833008 1.66683 0.833008H4.16683C4.62706 0.833008 5.00016 1.20611 5.00016 1.66634V4.16634C5.00016 4.62657 4.62706 4.99967 4.16683 4.99967H3.3335C3.3335 10.4768 7.85634 14.9997 13.3335 14.9997V14.1663C13.3335 13.7061 13.7066 13.333 14.1668 13.333H16.6668C17.1271 13.333 17.5002 13.7061 17.5002 14.1663V14.9997"
                      stroke="#E53935"
                      strokeWidth="1.66667"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
                <span
                  className="text-white/90"
                  style={{
                    fontFamily: 'var(--font-montserrat), sans-serif',
                    fontWeight: 400,
                    fontSize: '14px',
                    lineHeight: '21px',
                  }}
                >
                  +254 700 897 007 / +254 704 520 201
                </span>
              </div>

              {/* Email */}
              <div className="flex flex-row items-center gap-3">
                <div className="flex h-[20px] w-[20px] items-center justify-center">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 20 20"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M3.33366 3.33325H16.667C17.5837 3.33325 18.3337 4.08325 18.3337 4.99992V14.9999C18.3337 15.9166 17.5837 16.6666 16.667 16.6666H3.33366C2.41699 16.6666 1.66699 15.9166 1.66699 14.9999V4.99992C1.66699 4.08325 2.41699 3.33325 3.33366 3.33325Z"
                      stroke="#E53935"
                      strokeWidth="1.66667"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M18.3337 5L10.0003 10.8333L1.66699 5"
                      stroke="#E53935"
                      strokeWidth="1.66667"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
                <span
                  className="text-white/90"
                  style={{
                    fontFamily: 'var(--font-montserrat), sans-serif',
                    fontWeight: 400,
                    fontSize: '14px',
                    lineHeight: '21px',
                  }}
                >
                  optexopticals@gmail.com
                </span>
              </div>

              {/* Address */}
              <div className="flex flex-row gap-3">
                <div className="mt-0.5 flex h-[20px] w-[20px] items-center justify-center">
                  <div className="relative flex h-[20px] w-[17px] items-center justify-center">
                    <svg
                      width="17"
                      height="20"
                      viewBox="0 0 17 20"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                      className="absolute inset-0"
                    >
                      <path
                        d="M15.8335 8.33301C15.8335 14.1663 8.3335 19.1663 8.3335 19.1663C8.3335 19.1663 0.833496 14.1663 0.833496 8.33301C0.833496 4.19087 4.19136 0.833008 8.3335 0.833008C12.4757 0.833008 15.8335 4.19087 15.8335 8.33301Z"
                        stroke="#E53935"
                        strokeWidth="1.66667"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <svg
                      width="7"
                      height="7"
                      viewBox="0 0 7 7"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                      className="absolute left-[5px] top-[5px]"
                    >
                      <path
                        d="M3.3335 5.83301C4.71421 5.83301 5.8335 4.71372 5.8335 3.33301C5.8335 1.9523 4.71421 0.833008 3.3335 0.833008C1.95278 0.833008 0.833496 1.9523 0.833496 3.33301C0.833496 4.71372 1.95278 5.83301 3.3335 5.83301Z"
                        stroke="#E53935"
                        strokeWidth="1.66667"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </div>
                </div>
                <span
                  className="text-white/90"
                  style={{
                    fontFamily: 'var(--font-montserrat), sans-serif',
                    fontWeight: 400,
                    fontSize: '14px',
                    lineHeight: '21px',
                    maxWidth: '211px',
                  }}
                >
                  Krishna Park, next to Doctor's Park, 3rd Parklands, Nairobi, Kenya
                </span>
              </div>
            </div>
          </div>

          {/* 3–6. Link columns */}
          {COLUMNS.map((col) => (
            <nav
              key={col.title}
              aria-label={col.title}
              className="flex flex-shrink-0 flex-col"
              style={{ width: '123.2px', minHeight: '259.2px', gap: '24px' }}
            >
              <h4
                style={{
                  fontFamily: 'var(--font-poppins), sans-serif',
                  fontWeight: 600,
                  fontSize: '16px',
                  color: '#FFFFFF',
                  margin: 0,
                }}
              >
                {col.title}
              </h4>
              <ul className="flex flex-col text-white/60" style={LINK_LIST_STYLE}>
                {col.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className="transition-colors hover:text-white">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        {/* ROW 2: Newsletter Container */}
        <div className="flex w-full flex-col items-center justify-between rounded-[24px] border-t border-white/10 bg-white/5 px-8 py-8 lg:h-[145.6px] lg:flex-row lg:px-[32.8px] lg:py-[32.8px]">
          {/* Newsletter Text */}
          <div className="mb-6 flex flex-col gap-2 lg:mb-0 lg:w-[442.59px]">
            <h4
              style={{
                fontFamily: 'var(--font-poppins), sans-serif',
                fontWeight: 600,
                fontSize: '20px',
                lineHeight: '30px',
                letterSpacing: '-0.2px',
                color: '#FFFFFF',
                margin: 0,
              }}
            >
              Newsletter
            </h4>
            <p
              className="text-white/60"
              style={{
                fontFamily: 'var(--font-montserrat), sans-serif',
                fontWeight: 400,
                fontSize: '14px',
                lineHeight: '21px',
                margin: 0,
              }}
            >
              Offers, eye-care tips and new collections by email — launching soon. In the meantime,
              get in touch with any question.
            </p>
          </div>

          {/* No newsletter service exists yet, so nothing here submits or
              pretends to subscribe anyone. */}
          <div className="flex w-full flex-col items-center gap-3 sm:flex-row sm:justify-end lg:w-[447.01px]">
            <span
              className="rounded-[32px] border border-white/20 px-[20px] py-[12px] text-white/70"
              style={{ fontFamily: 'var(--font-montserrat), sans-serif', fontSize: '14px' }}
            >
              Newsletter coming soon
            </span>
            <Link
              href="/contact"
              className="flex items-center justify-center bg-[#E53935] text-white transition-transform hover:scale-105 active:scale-95"
              style={{
                width: '135.01px',
                height: '46.6px',
                borderRadius: '32px',
                fontFamily: 'var(--font-poppins), sans-serif',
                fontWeight: 600,
                fontSize: '14px',
              }}
            >
              Contact Us
            </Link>
          </div>
        </div>

        {/* ROW 3: Copyright & Socials */}
        <div className="flex w-full flex-col-reverse items-center justify-between gap-6 border-t border-white/10 pt-[32px] lg:h-[72.8px] lg:flex-row lg:gap-0">
          <p
            className="text-white/40"
            style={{
              fontFamily: 'var(--font-montserrat), sans-serif',
              fontWeight: 400,
              fontSize: '14px',
              margin: 0,
            }}
          >
            © {new Date().getFullYear()} Optex Opticians. All rights reserved.
          </p>

          <p
            className="text-white/40"
            style={{
              fontFamily: 'var(--font-montserrat), sans-serif',
              fontSize: '14px',
              margin: 0,
            }}
          >
            <Link href="/privacy" className="hover:text-white">
              Privacy
            </Link>
            {' · '}
            <Link href="/terms" className="hover:text-white">
              Terms
            </Link>
            {' · '}
            <CookieSettingsLink className="hover:text-white" />
          </p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
