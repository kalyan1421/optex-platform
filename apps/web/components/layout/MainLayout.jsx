'use client';

import { Suspense } from 'react';
import { usePathname } from 'next/navigation';
import Header from './Header';
import Footer from './Footer';
import NavigationProgress from './NavigationProgress';

export default function MainLayout({ children, categories }) {
  const pathname = usePathname();
  const isHomePage = pathname === '/';
  const isSpecialPage = ['/cart', '/profile', '/product'].some(
    (p) => pathname === p || pathname.startsWith('/product/'),
  );
  const hideNavFooter = ['/login', '/signup'].includes(pathname);

  return (
    <div className="relative flex min-h-screen flex-col bg-white">
      {/* F-16: skip link. The header carries a full nav plus a search box, so a
          keyboard or screen-reader user previously had to tab through the whole
          thing on every single page before reaching the content. Visually hidden
          until focused, which is the point — it appears for exactly the people
          who need it. */}
      <a
        href="#main-content"
        className="focus:bg-brand-blue sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:px-5 focus:py-3 focus:text-[14px] focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>
      {/* It reads the search params, which without this would make every page
          in the site wait for the browser. */}
      <Suspense fallback={null}>
        <NavigationProgress />
      </Suspense>
      {!hideNavFooter && <Header categories={categories} />}
      <main
        id="main-content"
        // -1 so the skip link can move focus here without adding the whole
        // region to the tab order.
        tabIndex={-1}
        // min-h-screen keeps the footer below the fold while a client page is
        // still deciding what to render (auth check, first fetch). Without it
        // the footer paints near the top and is then pushed down — measured
        // as CLS 0.87 on /profile and 0.1–0.5 on the other signed-in pages.
        //
        // Built as a list and joined with spaces: the two pieces used to be
        // glued together with no space ("min-h-screenpt-[124px]"), which is
        // one class that matches nothing, so every page lost both the minimum
        // height and its offset below the fixed header (/shop's heading sat
        // behind the header on a phone).
        className={[
          'flex w-full flex-1 flex-col transition-all duration-500 ease-in-out',
          hideNavFooter ? '' : 'min-h-screen',
          hideNavFooter
            ? ''
            : isHomePage
              ? 'overflow-x-clip'
              : // The header's own height at each width (top bar + nav). /about
                // and /eye-care used a shorter offset, which hid the top 21px
                // of their heroes behind the header.
                'pt-[124px] sm:pt-[128px] lg:pt-[108px]',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {children}
      </main>
      {!hideNavFooter && <Footer categories={categories} />}
    </div>
  );
}
