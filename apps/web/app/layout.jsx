import './globals.css';
import { Montserrat, Poppins } from 'next/font/google';
import { AuthProvider } from '@/context/AuthContext';
import { CartProvider } from '@/context/CartContext';
import { CompareProvider } from '@/context/CompareContext';
import { WishlistProvider } from '@/context/WishlistContext';
import MainLayout from '@/components/layout/MainLayout';
import CompareTray from '@/components/compare/CompareTray';
import CookieConsent from '@/components/consent/CookieConsent';
import WhatsAppButton from '@/components/support/WhatsAppButton';
import { loadWhatsappNumber } from '@/lib/support-server';
import { serializeJsonLd } from '@/lib/json-ld';
import { siteUrl } from '@/lib/site-url';
import { BUSINESS } from '@/lib/business';

// Two self-hosted families (no render-blocking Google Fonts stylesheet, no
// third-party request). globals.css maps every legacy family name onto these.
const montserrat = Montserrat({
  subsets: ['latin'],
  display: 'swap',
  variable: '--nf-montserrat',
});
const poppins = Poppins({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--nf-poppins',
});

const DESCRIPTION =
  'Eyewear in Kenya from Optex Opticians — prescription glasses, sunglasses, eye tests and eye care, with M-Pesa checkout.';

export const metadata = {
  // Without metadataBase, per-page `alternates.canonical` and OpenGraph URLs
  // render relative ("/shop"), which search engines cannot resolve. Resolved
  // through `siteUrl()` so this, robots.txt and the sitemap cannot disagree.
  metadataBase: new URL(siteUrl()),
  title: {
    default: 'Optex Opticians — Eyewear & Eye Care in Kenya',
    template: '%s',
  },
  description: DESCRIPTION,
  applicationName: 'Optex Opticians',
  openGraph: {
    type: 'website',
    siteName: 'Optex Opticians',
    locale: 'en_KE',
    title: 'Optex Opticians — Eyewear & Eye Care in Kenya',
    description: DESCRIPTION,
    url: '/',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Optex Opticians — Eyewear & Eye Care in Kenya',
    description: DESCRIPTION,
  },
  manifest: '/manifest.webmanifest',
};

export const viewport = {
  themeColor: '#2E3192',
};

const GA_ID = process.env.NEXT_PUBLIC_GA_ID;

export default async function RootLayout({ children }) {
  const origin = siteUrl();
  // SPEC-12 D: null (unset or unreachable) hides the WhatsApp button.
  const whatsappNumber = await loadWhatsappNumber();
  return (
    <html lang="en" className={`${montserrat.variable} ${poppins.variable}`}>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd({
              '@context': 'https://schema.org',
              '@type': ['LocalBusiness', 'MedicalOrganization'],
              name: BUSINESS.name,
              description:
                'Eyewear retailer in Nairobi, Kenya. Prescription glasses, sunglasses and eye care services.',
              url: origin,
              logo: `${origin}/icon-512.png`,
              image: `${origin}/icon-512.png`,
              telephone: BUSINESS.phone,
              email: BUSINESS.email,
              address: {
                '@type': 'PostalAddress',
                streetAddress: "Krishna Park, next to Doctor's Park, 3rd Parklands",
                addressCountry: 'KE',
                addressLocality: 'Nairobi',
                addressRegion: 'Nairobi County',
              },
              openingHoursSpecification: [
                {
                  '@type': 'OpeningHoursSpecification',
                  dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
                  opens: '09:00',
                  closes: '18:00',
                },
                {
                  '@type': 'OpeningHoursSpecification',
                  dayOfWeek: 'Saturday',
                  opens: '09:00',
                  closes: '17:00',
                },
              ],
              currenciesAccepted: 'KES',
              paymentAccepted: 'M-Pesa, Visa, Mastercard',
            }),
          }}
        />
      </head>
      <body>
        <AuthProvider>
          <CartProvider>
            <WishlistProvider>
              <CompareProvider>
                <MainLayout>{children}</MainLayout>
                <CompareTray />
                <WhatsAppButton number={whatsappNumber} global />
              </CompareProvider>
            </WishlistProvider>
          </CartProvider>
        </AuthProvider>
        {/* Cookie banner; GA4 (only when NEXT_PUBLIC_GA_ID is set) loads after opt-in. */}
        <CookieConsent gaId={GA_ID || null} />
      </body>
    </html>
  );
}
