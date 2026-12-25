'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import TryOnPlaceholder from './TryOnPlaceholder';

/**
 * Client-only boundary for the try-on studio. The studio touches the camera,
 * canvas and (lazily) MediaPipe, none of which exist on the server, and keeping
 * it behind `dynamic` means its code is only fetched by /try-on.
 */
const TryOnStudio = dynamic(() => import('./TryOnStudio'), {
  ssr: false,
  loading: () => <TryOnPlaceholder />,
});

/** Opens on the frame named in `?product=`, or the first one. */
export default function TryOnLoader({ frames }) {
  const requested = useSearchParams().get('product');
  const initialSlug = frames.some((f) => f.slug === requested)
    ? requested
    : (frames[0]?.slug ?? null);
  return <TryOnStudio frames={frames} initialSlug={initialSlug} />;
}
