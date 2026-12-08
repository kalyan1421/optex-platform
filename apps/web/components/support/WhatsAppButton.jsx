'use client';

import { usePathname } from 'next/navigation';
import { DEFAULT_WHATSAPP_MESSAGE, whatsappLink } from '@/lib/whatsapp';

/**
 * Floating WhatsApp click-to-chat button (SPEC-12 D). Renders nothing unless
 * staff have set `support.whatsapp_number`.
 *
 * `position: fixed`, so it overlays the page and never moves anything when it
 * appears (no layout shift). Sits below the compare tray (z-40) and the
 * cookie banner (z-60), which may cover it while they are open.
 *
 * The site-wide instance (`global`) steps aside on product pages, which
 * render their own instance with the product name prefilled.
 */
export default function WhatsAppButton({ number, message = DEFAULT_WHATSAPP_MESSAGE, global }) {
  const pathname = usePathname() ?? '';
  const href = whatsappLink(number, message);
  if (!href) return null;
  if (global && (pathname.startsWith('/product/') || HIDDEN_ON.includes(pathname))) return null;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with us on WhatsApp (opens in a new tab)"
      data-testid="whatsapp-button"
      className="fixed bottom-5 right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-[0_6px_20px_rgba(0,0,0,0.2)] transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1A1A2E] active:scale-95 sm:bottom-6 sm:right-6"
    >
      <svg viewBox="0 0 32 32" width="28" height="28" fill="currentColor" aria-hidden="true">
        <path d="M16.004 3C8.82 3 3 8.82 3 16c0 2.3.6 4.53 1.74 6.5L3 29l6.68-1.7A12.95 12.95 0 0 0 16 29c7.18 0 13-5.82 13-13S23.18 3 16.004 3Zm0 23.6c-2.03 0-4.02-.55-5.75-1.6l-.41-.24-3.96 1.01 1.06-3.86-.27-.4A10.56 10.56 0 0 1 5.4 16c0-5.85 4.76-10.6 10.6-10.6 5.85 0 10.6 4.75 10.6 10.6 0 5.85-4.75 10.6-10.6 10.6Zm5.82-7.94c-.32-.16-1.89-.93-2.18-1.04-.29-.11-.5-.16-.72.16-.21.32-.83 1.04-1.01 1.25-.19.21-.37.24-.69.08-.32-.16-1.35-.5-2.57-1.59-.95-.85-1.59-1.9-1.78-2.22-.19-.32-.02-.49.14-.65.14-.14.32-.37.48-.56.16-.19.21-.32.32-.53.11-.21.05-.4-.03-.56-.08-.16-.72-1.73-.98-2.37-.26-.62-.52-.54-.72-.55h-.61c-.21 0-.56.08-.85.4-.29.32-1.12 1.09-1.12 2.66 0 1.57 1.14 3.09 1.3 3.3.16.21 2.25 3.43 5.44 4.81.76.33 1.35.52 1.81.67.76.24 1.45.21 2 .13.61-.09 1.89-.77 2.16-1.52.27-.75.27-1.39.19-1.52-.08-.13-.29-.21-.61-.37Z" />
      </svg>
    </a>
  );
}

/** Pages where a floating button would sit on top of the main task. */
const HIDDEN_ON = ['/checkout', '/try-on', '/login', '/signup'];
