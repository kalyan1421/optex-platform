'use client';

import { useEffect } from 'react';

/**
 * While `active`, keeps the height of `ref`'s element in the CSS variable
 * `name` on the page, so other fixed messages can sit above it at any screen
 * width. Without the element the variable is absent: always read it with a
 * `0px` fallback.
 */
export function usePublishedHeight(ref, name, active) {
  useEffect(() => {
    const element = ref.current;
    if (!active || !element) return undefined;
    const root = document.documentElement;
    const publish = () => root.style.setProperty(name, `${element.offsetHeight}px`);
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      root.style.removeProperty(name);
    };
  }, [ref, name, active]);
}
