'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Script from 'next/script';
import {
  CONSENT_EVENT,
  OPEN_SETTINGS_EVENT,
  clearAnalyticsCookies,
  readConsent,
  writeConsent,
} from '@/lib/consent';
import { usePublishedHeight } from '@/lib/use-published-height';

/**
 * Cookie banner + consent-gated GA4 (wave 4).
 *
 * Default is essential cookies only: nothing from Google loads until the
 * visitor clicks "Accept analytics". The choice lasts 6 months (lib/consent.js)
 * and can be changed from the footer's "Cookie settings" link. When analytics
 * consent is withdrawn GA is disabled for the rest of the page and its cookies
 * are cleared; the script itself cannot be unloaded, so the next page view is
 * the first fully clean one.
 *
 * `gaId` comes from NEXT_PUBLIC_GA_ID; without it there is no analytics at all
 * and the banner only records the choice.
 */
export default function CookieConsent({ gaId }) {
  // `undefined` until mounted, so server and first client render agree (no banner).
  const [consent, setConsent] = useState(undefined);
  const [open, setOpen] = useState(false);
  const noticeRef = useRef(null);

  useEffect(() => {
    const current = readConsent();
    setConsent(current);
    setOpen(current === null);
    const onOpen = () => setOpen(true);
    const onChange = (e) => setConsent(e.detail);
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
    window.addEventListener(CONSENT_EVENT, onChange);
    return () => {
      window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
      window.removeEventListener(CONSENT_EVENT, onChange);
    };
  }, []);

  // The cart's messages and the compare bar sit above this notice.
  usePublishedHeight(noticeRef, '--cookie-notice-height', open);

  function choose(value) {
    if (value === 'essential' && gaId) {
      window[`ga-disable-${gaId}`] = true;
      clearAnalyticsCookies();
    }
    if (value === 'analytics' && gaId) window[`ga-disable-${gaId}`] = false;
    writeConsent(value);
    setOpen(false);
  }

  const analyticsOn = Boolean(gaId) && consent === 'analytics';

  return (
    <>
      {analyticsOn ? (
        <>
          <Script
            id="ga4-src"
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`}
            strategy="afterInteractive"
          />
          <Script id="ga4-init" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(gaId)},{anonymize_ip:true});`}
          </Script>
        </>
      ) : null}

      {open ? (
        <div
          ref={noticeRef}
          role="dialog"
          aria-modal="false"
          aria-labelledby="cookie-consent-title"
          data-testid="cookie-consent"
          className="fixed inset-x-0 bottom-0 z-[60] border-t border-gray-200 bg-white px-4 py-4 shadow-[0_-8px_24px_rgba(26,26,46,0.12)] sm:px-6"
        >
          <div className="mx-auto flex max-w-[1240px] flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="text-[14px] leading-relaxed text-[#4A4A5A]">
              <p
                id="cookie-consent-title"
                className="text-brand-dark mb-1 text-[15px] font-bold"
                style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
              >
                Cookies on Optex
              </p>
              <p>
                We use essential cookies to keep you signed in and remember your cart. With your
                permission we also use Google Analytics to understand how the site is used. You can
                change your choice at any time from &ldquo;Cookie settings&rdquo; in the footer.{' '}
                <Link href="/privacy" className="text-brand-blue font-semibold underline">
                  Privacy policy
                </Link>
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={() => choose('essential')}
                className="border-brand-blue text-brand-blue rounded-full border px-4 py-2 text-[14px] font-semibold"
              >
                Essential only
              </button>
              <button
                type="button"
                onClick={() => choose('analytics')}
                className="bg-brand-blue rounded-full px-4 py-2 text-[14px] font-semibold text-white"
              >
                Accept analytics
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
