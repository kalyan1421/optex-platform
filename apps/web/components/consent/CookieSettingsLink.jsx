'use client';

import { openCookieSettings } from '@/lib/consent';

/** Footer "Cookie settings" link: reopens the consent banner. */
export default function CookieSettingsLink({ className = '' }) {
  return (
    <button type="button" onClick={openCookieSettings} className={className}>
      Cookie settings
    </button>
  );
}
