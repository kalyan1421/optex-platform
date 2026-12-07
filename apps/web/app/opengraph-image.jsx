import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

/**
 * Default social-share card (1200×630) for every page that does not set its
 * own — the PDP sets the product photo instead. Rendered once at build time.
 */
export const alt = 'Optex Opticians — Eyewear & Eye Care in Kenya';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function OpenGraphImage() {
  const logo = await readFile(join(process.cwd(), 'public', 'icon-512.png'));
  const logoSrc = `data:image/png;base64,${logo.toString('base64')}`;

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#2E3192',
          gap: 64,
          padding: 80,
        }}
      >
        <div
          style={{
            display: 'flex',
            background: '#ffffff',
            borderRadius: 48,
            padding: 24,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
          <img src={logoSrc} width={300} height={300} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', color: '#ffffff', maxWidth: 620 }}>
          <div style={{ fontSize: 72, fontWeight: 700, lineHeight: 1.1 }}>Optex Opticians</div>
          <div style={{ fontSize: 36, marginTop: 24, color: '#D6D7F0', lineHeight: 1.3 }}>
            Eyewear, eye tests and eye care in Kenya
          </div>
          <div
            style={{
              display: 'flex',
              marginTop: 40,
              fontSize: 28,
              color: '#ffffff',
              background: '#E53935',
              borderRadius: 999,
              padding: '12px 32px',
              alignSelf: 'flex-start',
            }}
          >
            Shop online · Pay with M-Pesa
          </div>
        </div>
      </div>
    ),
    size,
  );
}
