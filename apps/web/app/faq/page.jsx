import Link from 'next/link';
import { LegalPage } from '@/components/legal/LegalPage';
import { serializeJsonLd } from '@/lib/json-ld';
import { DELIVERY_FEE_KES } from '@/lib/pricing';
import { kes } from '@/lib/money';
import { BUSINESS } from '@/lib/business';

export const metadata = {
  title: 'Frequently Asked Questions | Optex Opticians',
  description:
    'Answers about ordering, payment (cash on delivery, M-Pesa, card), delivery, prescriptions, returns and your account at Optex Opticians.',
  alternates: { canonical: '/faq' },
};

/** Plain-text answers so the same copy feeds the page and the FAQPage JSON-LD. */
const FAQS = [
  {
    q: 'How can I pay?',
    a: 'You can pay cash on delivery (pay the courier or the branch when you receive your order), by M-Pesa — we send a payment prompt to your phone — or by card and other methods on Pesapal’s secure payment page.',
  },
  {
    q: 'How much is delivery?',
    a: `Delivery is a flat ${kes(DELIVERY_FEE_KES)} per order anywhere we deliver in Kenya. Collecting your order from an Optex branch is free.`,
  },
  {
    q: 'How long does delivery take?',
    a: 'Usually 1–2 business days in Nairobi and 2–4 business days elsewhere once your order is ready. Prescription lenses can add a few days before dispatch.',
  },
  {
    q: 'I did not get the M-Pesa prompt. What should I do?',
    a: 'Check that the number is a Safaricom line in the form 07XX or 01XX and that your phone is on. From your order page you can send the prompt again, change the number, or choose another payment method while the order is still awaiting payment.',
  },
  {
    q: 'What happens if I do not complete payment?',
    a: 'Orders paid online are held while you pay. If payment is not completed within the payment window, the order is cancelled automatically and nothing is charged.',
  },
  {
    q: 'Can I order prescription glasses online?',
    a: 'Yes. Upload a copy of your prescription from your profile, or book an eye test at a branch if you do not have a recent one. Prescription and eye-health information is handled as sensitive data with your consent.',
  },
  {
    q: 'Can I return glasses if I change my mind?',
    a: 'Online orders are not eligible for change-of-mind refunds. If an item arrives damaged, incorrect or defective, contact us and we will repair, replace or exchange it, or refund you where we cannot put it right.',
  },
  {
    q: 'Is there a warranty?',
    a: 'Yes — frames carry a warranty against manufacturing defects and prescription lenses against defects and lab errors. See the Warranty Policy for the periods and what is covered.',
  },
  {
    q: 'How do I track my order?',
    a: 'Sign in and open your profile: each order has a tracking page. We also send SMS and email updates as the order progresses.',
  },
  {
    q: 'How do I delete my account?',
    a: 'Sign in and go to Profile → Security → Delete account, or ask us by email. Orders and payment records are kept for tax purposes without your personal details.',
  },
  {
    q: 'How do I contact Optex?',
    a: `Email ${BUSINESS.email}, call ${BUSINESS.phone}, use the contact form, or visit us at ${BUSINESS.address}.`,
  },
];

const LINKS = {
  'Is there a warranty?': '/warranty',
  'Can I return glasses if I change my mind?': '/returns',
  'How much is delivery?': '/delivery',
  'How do I delete my account?': '/account-deletion',
  'How do I contact Optex?': '/contact',
};

export default function FaqPage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQS.map(({ q, a }) => ({
      '@type': 'Question',
      name: q,
      acceptedAnswer: { '@type': 'Answer', text: a },
    })),
  };

  return (
    <LegalPage eyebrow="HELP" title="Frequently asked questions">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <div className="divide-y divide-gray-100 rounded-[20px] border border-gray-100">
        {FAQS.map(({ q, a }) => (
          <details key={q} className="group px-6 py-5">
            <summary className="text-brand-blue cursor-pointer list-none text-[17px] font-bold marker:hidden">
              <span className="flex items-center justify-between gap-4">
                {q}
                <span aria-hidden="true" className="transition-transform group-open:rotate-45">
                  +
                </span>
              </span>
            </summary>
            <p className="mt-3">
              {a}
              {LINKS[q] ? (
                <>
                  {' '}
                  <Link href={LINKS[q]} className="text-brand-blue font-semibold underline">
                    Read more
                  </Link>
                </>
              ) : null}
            </p>
          </details>
        ))}
      </div>
    </LegalPage>
  );
}
