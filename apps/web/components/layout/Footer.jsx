import Image from 'next/image';
import Link from 'next/link';
import React from 'react';
import CookieSettingsLink from '@/components/consent/CookieSettingsLink';
import { BUSINESS } from '@/lib/business';
import { navCategories } from '@/lib/nav-categories';
import NewsletterForm from './NewsletterForm';

/** The Shop column holds this many categories before it outgrows the row. */
const MAX_CATEGORIES = 5;

/** Footer columns — every entry is a real page. */
const columns = (categories) => [
  {
    title: 'Shop',
    links: [
      ...navCategories(categories)
        .slice(0, MAX_CATEGORIES)
        .map((c) => ({ label: c.name, href: `/category/${c.slug}` })),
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

/** 45 px tall tap area on a 21 px line, like the link columns. */
const CONTACT_LINK = '-my-3 inline-block py-3 transition-colors hover:text-white hover:underline';

const LINK_LIST_STYLE = {
  gap: '16px',
  fontFamily: 'var(--font-montserrat), sans-serif',
  fontWeight: 400,
  fontSize: '14px',
  lineHeight: '21px',
};

const Footer = ({ categories }) => {
  return (
    <footer className="flex w-full flex-col items-center bg-[#1A1A1A] px-6 xl:px-[100px] xl:pb-[80px] xl:pt-[80px]">
      <div className="flex w-full flex-col xl:w-[1240px]" style={{ gap: '60px' }}>
        {/* ROW 1: Logo, Info & 4 Link Columns (All 6 are direct siblings for perfect spacing).
            One row from `xl:` (it needs 1240px); below that a grid, so a
            tablet gets the links four across instead of one long column. */}
        <div className="grid w-full grid-cols-2 items-start gap-x-6 gap-y-10 md:grid-cols-4 xl:flex xl:h-[259.2px] xl:flex-row xl:justify-between xl:gap-0">
          {/* 1. Logo Box */}
          <div
            className="col-span-2 flex h-[160px] w-[172px] flex-shrink-0 items-center justify-center overflow-hidden bg-[#FFFFFF] md:col-span-1 xl:h-[259.2px] xl:w-[279.03px]"
            style={{ borderRadius: '32px' }}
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
          <div className="col-span-2 flex flex-shrink-0 flex-col md:col-span-3 xl:h-[259.2px] xl:w-[296px]">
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
                  <a href={BUSINESS.phoneHref} className={CONTACT_LINK}>
                    {BUSINESS.phone}
                  </a>{' '}
                  /{' '}
                  <a href={BUSINESS.phoneSecondaryHref} className={CONTACT_LINK}>
                    {BUSINESS.phoneSecondary}
                  </a>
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
                <a
                  href={`mailto:${BUSINESS.email}`}
                  className={`text-white/90 ${CONTACT_LINK}`}
                  style={{
                    fontFamily: 'var(--font-montserrat), sans-serif',
                    fontWeight: 400,
                    fontSize: '14px',
                    lineHeight: '21px',
                  }}
                >
                  {BUSINESS.email}
                </a>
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
          {columns(categories).map((col) => (
            <nav
              key={col.title}
              aria-label={col.title}
              className="flex flex-shrink-0 flex-col gap-6 xl:min-h-[259.2px] xl:w-[123.2px]"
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
                    {/* -my-3 py-3: a 45 px tall tap area on a 21 px line, with
                        the list's spacing unchanged (phone audit C19). */}
                    <Link
                      href={link.href}
                      className="-my-3 inline-block py-3 transition-colors hover:text-white"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        {/* ROW 2: Newsletter Container */}
        <div className="flex w-full flex-col items-center justify-between rounded-[24px] border-t border-white/10 bg-white/5 px-8 py-8 xl:h-[145.6px] xl:flex-row xl:px-[32.8px] xl:py-[32.8px]">
          {/* Newsletter Text */}
          <div className="mb-6 flex flex-col gap-2 xl:mb-0 xl:w-[442.59px]">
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
              Offers, eye-care tips and new collections by email. Unsubscribe any time; see our{' '}
              <Link href="/privacy" className="underline hover:text-white">
                privacy policy
              </Link>
              .
            </p>
          </div>

          {/* SPEC-12 D: POST /api/newsletter (collect only for now). */}
          <NewsletterForm />
        </div>

        {/* ROW 3: Copyright & Socials */}
        <div className="flex w-full flex-col-reverse items-center justify-between gap-6 border-t border-white/10 pt-[32px] xl:h-[72.8px] xl:flex-row xl:gap-0">
          <p
            className="text-white/70"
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
            className="text-white/70"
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
