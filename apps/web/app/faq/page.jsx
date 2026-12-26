import Link from 'next/link';
import { LegalPage } from '@/components/legal/LegalPage';
import { serializeJsonLd } from '@/lib/json-ld';
import { loadDeliverySettings } from '@/lib/delivery-server';
import { loadDeliveryZones, lowestFee } from '@/lib/delivery-zones-server';
import { kes } from '@/lib/money';
import { BUSINESS } from '@/lib/business';
import { markdownToPlainText, parseFaqMarkdown } from '@optex/validators';
import MarkdownBlock from '@/components/legal/MarkdownBlock';
import { loadContentBlock } from '@/lib/content-server';

export const metadata = {
  title: 'Frequently Asked Questions | Optex Opticians',
  description:
    'Answers about ordering, payment (cash on delivery, M-Pesa, card), delivery, prescriptions, returns and your account at Optex Opticians.',
  alternates: { canonical: '/faq' },
};

/** Delivery answer built from the admin-configured settings. */
function deliveryAnswer(s, zones) {
  const pickup = s.pickupInStore
    ? ' Collecting your order from an Optex branch is always free.'
    : '';
  if (zones.length > 0) {
    return `Delivery is from ${kes(lowestFee(s.flatFeeKes, zones))} per order, depending on your county. Checkout shows the charge before you pay.${pickup}`;
  }
  const free =
    s.freeOverKes !== null && s.freeOverKes !== undefined
      ? ` Delivery is free on orders of ${kes(s.freeOverKes)} or more.`
      : '';
  return `Delivery is ${kes(s.flatFeeKes)} per order anywhere we deliver in Kenya.${free}${pickup}`;
}

/** Plain-text answers so the same copy feeds the page and the FAQPage JSON-LD. */
const buildFaqs = (delivery, zones) => [
  {
    q: 'How can I pay?',
    a: 'You can pay cash on delivery (pay the courier or the branch when you receive your order), by M-Pesa — we send a payment prompt to your phone — or by card and other methods on Pesapal’s secure payment page.',
  },
  {
    q: 'How much is delivery?',
    a: deliveryAnswer(delivery, zones),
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
    q: 'Is the eye test free?',
    a: 'No. Booking online costs nothing, and the eye test itself is paid at the branch on the day of your visit. The branch can tell you the fee when it confirms your booking.',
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

export default async function FaqPage() {
  const [delivery, zones, extraMarkdown] = await Promise.all([
    loadDeliverySettings(),
    loadDeliveryZones(),
    loadContentBlock('faq_extra'),
  ]);
  // Built-in answers first, then staff-added entries (Admin → Policy Pages),
  // written as "## Question" + answer in Markdown.
  const FAQS = [
    ...buildFaqs(delivery, zones),
    ...parseFaqMarkdown(extraMarkdown).map(({ question, answer }) => ({
      q: question,
      a: markdownToPlainText(answer),
      markdown: answer,
    })),
  ];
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
        {FAQS.map(({ q, a, markdown }, i) => (
          <details key={`${i}-${q}`} className="group px-6 py-5">
            <summary className="text-brand-blue cursor-pointer list-none text-[17px] font-bold marker:hidden">
              <span className="flex items-center justify-between gap-4">
                {q}
                <span aria-hidden="true" className="transition-transform group-open:rotate-45">
                  +
                </span>
              </span>
            </summary>
            {markdown ? (
              <MarkdownBlock markdown={markdown} className="mt-3" />
            ) : (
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
            )}
          </details>
        ))}
      </div>
    </LegalPage>
  );
}
