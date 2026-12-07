'use client';

import dynamic from 'next/dynamic';

/**
 * Client-only boundary for the try-on studio. The studio touches the camera,
 * canvas and (lazily) MediaPipe, none of which exist on the server, and keeping
 * it behind `dynamic` means its code is only fetched by /try-on.
 */
const TryOnStudio = dynamic(() => import('./TryOnStudio'), {
  ssr: false,
  loading: () => (
    <div
      className="flex aspect-[4/3] w-full items-center justify-center rounded-[24px] bg-[#1A1A2E] text-white/80"
      role="status"
    >
      Loading virtual try-on…
    </div>
  ),
});

export default function TryOnLoader(props) {
  return <TryOnStudio {...props} />;
}
