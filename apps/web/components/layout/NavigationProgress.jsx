'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

// A quick page change shows nothing; one that never happens lets go.
const SHOW_AFTER_MS = 150;
const GIVE_UP_MS = 20_000;

/** The page a click on `event` will open here, or null. */
function destination(event) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return null;
  }
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
  if (!link || link.hasAttribute('download')) return null;
  if (link.target && link.target !== '_self') return null;
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  const { pathname, search } = window.location;
  return url.pathname === pathname && url.search === search ? null : url;
}

/**
 * A thin bar along the top while the next page is on its way. On a slow
 * connection a tapped link used to change nothing for seconds, so people
 * tapped again.
 */
export default function NavigationProgress() {
  const here = `${usePathname()}?${useSearchParams()}`;
  // Where they were when they tapped: arriving anywhere else ends it.
  const [leaving, setLeaving] = useState(null);

  useEffect(() => {
    let timer;
    function handleClick(event) {
      if (!destination(event)) return;
      clearTimeout(timer);
      timer = setTimeout(() => setLeaving(here), SHOW_AFTER_MS);
    }
    document.addEventListener('click', handleClick);
    return () => {
      document.removeEventListener('click', handleClick);
      clearTimeout(timer);
      setLeaving(null);
    };
  }, [here]);

  useEffect(() => {
    if (!leaving) return undefined;
    const timer = setTimeout(() => setLeaving(null), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [leaving]);

  if (leaving !== here) return null;
  return (
    <div
      role="progressbar"
      aria-label="Loading page"
      data-testid="navigation-progress"
      className="bg-brand-blue/15 fixed inset-x-0 top-0 z-[60] h-[3px] overflow-hidden"
    >
      <div className="navigation-progress-bar bg-brand-blue h-full w-1/3" />
    </div>
  );
}
