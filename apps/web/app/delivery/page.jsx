import Link from 'next/link';
import { LegalPage, Section, Bullets } from '@/components/legal/LegalPage';
import { kes } from '@/lib/money';
import { loadDeliverySettings } from '@/lib/delivery-server';
import { loadDeliveryZones, lowestFee } from '@/lib/delivery-zones-server';
import MarkdownBlock from '@/components/legal/MarkdownBlock';
import { loadContentBlock } from '@/lib/content-server';

export const metadata = {
  title: 'Delivery Policy | Optex Opticians',
  description:
    'Delivery across Kenya, free over a set order value, or free collection from an Optex branch.',
  alternates: { canonical: '/delivery' },
};

export default async function DeliveryPage() {
  const [settings, zones, notes] = await Promise.all([
    loadDeliverySettings(),
    loadDeliveryZones(),
    // Staff-edited notes (Admin → Policy Pages) replace the built-in sections
    // below the charges; the charges themselves always come from settings.
    loadContentBlock('delivery_notes'),
  ]);
  return (
    <LegalPage eyebrow="SHIPPING & DELIVERY" title="Delivery Policy" updated="7 December 2026">
      <Section title="Delivery options and charges">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-[20px] border border-gray-100 bg-[#f8f9fa] p-6">
            <p className="text-brand-blue text-[18px] font-black">Home or office delivery</p>
            <p className="mt-1 text-[22px] font-black text-gray-900">
              {zones.length > 0
                ? `From ${kes(lowestFee(settings.flatFeeKes, zones))}`
                : `${kes(settings.flatFeeKes)} flat`}
            </p>
            <p className="mt-2">
              {zones.length > 0
                ? 'One charge per order, depending on your county.'
                : 'One charge per order, anywhere we deliver in Kenya.'}{' '}
              Usually 1–2 business days in Nairobi and 2–4 business days elsewhere after your order
              is confirmed and ready.
            </p>
          </div>
          {settings.pickupInStore !== false && (
            <div className="rounded-[20px] border border-gray-100 bg-[#f8f9fa] p-6">
              <p className="text-brand-blue text-[18px] font-black">Collect from a branch</p>
              <p className="mt-1 text-[22px] font-black text-gray-900">Free</p>
              <p className="mt-2">
                Choose &ldquo;Branch collection&rdquo; at checkout and we will contact you when your
                order is ready. Bring your order number.
              </p>
            </div>
          )}
        </div>
        {zones.length > 0 && (
          <Bullets
            items={[
              ...zones.map((zone) => (
                <>
                  <strong>{zone.name}</strong> ({zone.counties.join(', ')}): {kes(zone.feeKes)}
                  {zone.freeFromKes != null && `, free from ${kes(zone.freeFromKes)}`}
                </>
              )),
              <>
                <strong>All other counties</strong>: {kes(settings.flatFeeKes)}
                {settings.freeOverKes != null && `, free from ${kes(settings.freeOverKes)}`}
              </>,
            ]}
          />
        )}
        <p>
          The delivery charge is shown in your cart and calculated again by our server at checkout,
          so the total you approve is the total you pay.{' '}
          {zones.length > 0
            ? 'Free delivery counts your frames and lenses, before any promo discount.'
            : settings.freeOverKes != null
              ? `Delivery is free when your order (frames and lenses, before any promo discount) comes to ${kes(settings.freeOverKes)} or more.`
              : 'There is no free-delivery threshold at present.'}
          {settings.nairobiSameDay && ' Same-day delivery is available within Nairobi.'}
        </p>
      </Section>

      {notes ? <MarkdownBlock markdown={notes} /> : <BuiltInNotes />}
    </LegalPage>
  );
}

/** The built-in delivery notes, shown until staff edit them. */
function BuiltInNotes() {
  return (
    <>
      <Section title="Paying for your order">
        <Bullets
          items={[
            <>
              <strong>Cash on delivery</strong> — pay the courier (or the branch, for collection)
              when your order is handed over. Please have the exact amount shown on your order.
            </>,
            <>
              <strong>M-Pesa or card (Pesapal)</strong> — pay online at checkout. Unpaid online
              orders are cancelled automatically after the payment window.
            </>,
          ]}
        />
      </Section>

      <Section title="When your order ships">
        <Bullets
          items={[
            'Cash-on-delivery orders are prepared straight away; online orders once payment is confirmed.',
            'Prescription glasses need time to make your lenses, which can add a few days before dispatch.',
            'Delivery times are estimates, not guarantees, and can be affected by courier delays, public holidays and remote locations.',
          ]}
        />
      </Section>

      <Section title="Tracking your order">
        <p>
          We send SMS and email updates as your order moves from received to processing, dispatched
          and delivered. You can follow it any time from{' '}
          <Link href="/profile" className="text-brand-blue font-semibold underline">
            your profile
          </Link>
          , where each order has a tracking page.
        </p>
      </Section>

      <Section title="Receiving your order">
        <p>
          Please check the package when it arrives. If it is damaged or something is wrong, tell us
          promptly — see our{' '}
          <Link href="/returns" className="text-brand-blue font-semibold underline">
            Returns Policy
          </Link>
          .
        </p>
      </Section>
    </>
  );
}
