import Link from 'next/link';
import { LegalPage, Section, Bullets } from '@/components/legal/LegalPage';
import { BUSINESS } from '@/lib/business';
import MarkdownBlock from '@/components/legal/MarkdownBlock';
import { loadContentBlock } from '@/lib/content-server';

export const metadata = {
  title: 'Returns Policy | Optex Opticians',
  description:
    'Optex Opticians returns policy: no change-of-mind refunds on online orders; damaged, incorrect or defective items are put right.',
  alternates: { canonical: '/returns' },
};

export default async function ReturnsPage() {
  // Staff-edited text (Admin → Policy Pages) replaces the built-in copy below.
  const edited = await loadContentBlock('returns');
  if (edited) {
    return (
      <LegalPage eyebrow="CUSTOMER CARE" title="Returns Policy">
        <MarkdownBlock markdown={edited} />
      </LegalPage>
    );
  }
  return (
    <LegalPage eyebrow="CUSTOMER CARE" title="Returns Policy" updated="7 December 2026">
      <Section title="No general refunds">
        <p>
          Online orders are not eligible for general refunds or change-of-mind returns. Frames are
          fitted and lenses are made to your prescription, so please check your frame, lens and
          prescription choices before you pay. If you are unsure, visit a branch or{' '}
          <Link href="/appointments" className="text-brand-blue font-semibold underline">
            book an eye test
          </Link>{' '}
          first.
        </p>
      </Section>

      <Section title="When we will put it right">
        <p>Contact us promptly if any of the following applies to your order:</p>
        <Bullets
          items={[
            'the item arrived damaged, or is materially different from what you ordered;',
            'we supplied the wrong frame, size or prescription configuration;',
            'the item has a manufacturing defect (see also our Warranty Policy);',
            'you need help with fitting or adjustment.',
          ]}
        />
        <p>
          We will review the order and any photos, prescription or warranty information. If the
          problem is confirmed, we will explain the remedy before going ahead — a repair,
          replacement or exchange, or a refund to the original payment method where we cannot put it
          right.
        </p>
      </Section>

      <Section title="Prescription lenses">
        <Bullets
          items={[
            'Prescription lenses are cut and glazed for you and cannot be returned unless they are defective or were made incorrectly by us.',
            'A change in your prescription after purchase is not a defect. Talk to us about re-glazing your frame with new lenses.',
          ]}
        />
      </Section>

      <Section title="Cancelled or unpaid orders">
        <p>
          An order that is not paid within the payment window is cancelled automatically and no
          money is taken. If we cancel an order you have already paid for — for example because an
          item is unavailable — we refund the payment in full.
        </p>
      </Section>

      <Section title="How to raise a return">
        <Bullets
          items={[
            <>
              <strong>In a branch:</strong> bring the item and your order number or confirmation to
              any Optex branch.
            </>,
            <>
              <strong>By email:</strong> write to{' '}
              <a
                className="text-brand-blue font-semibold underline"
                href={`mailto:${BUSINESS.email}`}
              >
                {BUSINESS.email}
              </a>{' '}
              with your order number and, where possible, photos of the problem. We will arrange
              collection or tell you how to send it back.
            </>,
          ]}
        />
      </Section>

      <Section title="Your statutory rights">
        <p>
          Nothing in this policy affects your rights under Kenyan law, including the Consumer
          Protection Act, 2012. See also our{' '}
          <Link href="/warranty" className="text-brand-blue font-semibold underline">
            Warranty Policy
          </Link>{' '}
          and{' '}
          <Link href="/delivery" className="text-brand-blue font-semibold underline">
            Delivery Policy
          </Link>
          .
        </p>
      </Section>
    </LegalPage>
  );
}
