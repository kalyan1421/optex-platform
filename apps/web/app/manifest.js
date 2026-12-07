/** Web app manifest (`/manifest.webmanifest`). Icons generated from the logo. */
export default function manifest() {
  return {
    name: 'Optex Opticians',
    short_name: 'Optex',
    description: 'Eyewear and eye care in Kenya.',
    start_url: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#2E3192',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
