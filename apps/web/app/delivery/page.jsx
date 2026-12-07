import Link from 'next/link';
import { LegalPage, Section, Bullets } from '@/components/legal/LegalPage';
import { DELIVERY_FEE_KES } from '@/lib/pricing';
import { kes } from '@/lib/money';
import { publicApi } from '@/lib/api-server';

/**
 * The fee and threshold are admin-configurable (Admin → Settings → Lenses &
 * delivery). Read them from the public API, falling back to the historic flat
 * fee when the API is unreachable (e.g. at build time).
 */
async function loadDeliverySettings() {
  try {
    return await publicApi({
      revalidate: 300,
      tags: ['delivery-settings'],
    }).lenses.deliverySettings();
  } catch {
    return {
      flatFeeKes: DELIVERY_FEE_KES,
      freeOverKes: null,
      nairobiSameDay: false,
      pickupInStore: true,
    };
  }
}

export const metadata = {
  title: 'Delivery Policy | Optex Opticians',
  description: 'Delivery across Kenya for a flat fee, or free collection from an Optex branch.',
  alternates: { canonical: '/delivery' },
};

export default async function DeliveryPage() {
  const settings = await loadDeliverySettings();
  return (
    <LegalPage eyebrow="SHIPPING & DELIVERY" title="Delivery Policy" updated="7 December 2026">
      <Section title="Delivery options and charges">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-[20px] border border-gray-100 bg-[#f8f9fa] p-6">
            <p className="text-brand-blue text-[18px] font-black">Home or office delivery</p>
            <p className="mt-1 text-[22px] font-black text-gray-900">
              {kes(settings.flatFeeKes)} flat
            </p>
            <p className="mt-2">
              One charge per order, anywhere we deliver in Kenya. Usually 1–2 business days in
              Nairobi and 2–4 business days elsewhere after your order is confirmed and ready.
            </p>
          </div>
          <div className="rounded-[20px] border border-gray-100 bg-[#f8f9fa] p-6">
            <p className="text-brand-blue text-[18px] font-black">Collect from a branch</p>
            <p className="mt-1 text-[22px] font-black text-gray-900">Free</p>
            <p className="mt-2">
              Choose &ldquo;Branch collection&rdquo; at checkout and we will contact you when your
              order is ready. Bring your order number.
            </p>
          </div>
        </div>
        <p>
          The delivery charge is shown in your cart and calculated again by our server at checkout,
          so the total you approve is the total you pay.{' '}
          {settings.freeOverKes != null
            ? `Delivery is free when your order (frames and lenses, before any promo discount) comes to ${kes(settings.freeOverKes)} or more.`
            : 'There is no free-delivery threshold at present.'}
          {settings.nairobiSameDay && ' Same-day delivery is available within Nairobi.'}
        </p>
      </Section>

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
    </LegalPage>
  );
}
