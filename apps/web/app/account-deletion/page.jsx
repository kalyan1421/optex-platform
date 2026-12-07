import Link from 'next/link';
import { LegalPage, Section, Bullets } from '@/components/legal/LegalPage';
import { BUSINESS } from '@/lib/business';

/**
 * Public account-deletion page. Google Play requires a public URL that
 * explains how to delete an account and what happens to the data, reachable
 * without installing the app. Mirrors contract C1 (`POST /api/me/delete`).
 */
export const metadata = {
  title: 'Delete Your Account | Optex Opticians',
  description:
    'How to delete your Optex Opticians account on the website, in the app or by email, and what data is deleted or retained.',
  alternates: { canonical: '/account-deletion' },
};

export default async function AccountDeletionPage(props) {
  const searchParams = (await props.searchParams) ?? {};
  const justDeleted = searchParams.deleted === '1';
  return (
    <LegalPage eyebrow="YOUR DATA" title="Deleting your account" updated="7 December 2026">
      {justDeleted ? (
        <p
          role="status"
          className="rounded-[16px] border border-green-200 bg-green-50 px-5 py-4 font-semibold text-green-800"
        >
          Your account has been deleted and you have been signed out.
        </p>
      ) : null}
      <Section title="Delete it yourself">
        <Bullets
          items={[
            <>
              <strong>On the website:</strong> sign in, open{' '}
              <Link href="/profile/security" className="text-brand-blue font-semibold underline">
                Profile → Security
              </Link>
              , choose <em>Delete account</em>, type <strong>DELETE</strong> to confirm, and submit.
              You are signed out straight away.
            </>,
            <>
              <strong>In the Optex app:</strong> go to Profile → Delete account and confirm.
            </>,
          ]}
        />
        <p>
          If you have an order that is still awaiting payment, being prepared or on its way, we will
          ask you to wait until it is delivered or cancelled — deleting the account would leave us
          unable to contact you about it.
        </p>
      </Section>

      <Section title="Ask us to delete it">
        <p>
          If you cannot sign in or do not use the app, email{' '}
          <a className="text-brand-blue font-semibold underline" href={`mailto:${BUSINESS.email}`}>
            {BUSINESS.email}
          </a>{' '}
          from the email address on your account with the subject &ldquo;Delete my account&rdquo;,
          call {BUSINESS.phone}, or use our{' '}
          <Link href="/contact" className="text-brand-blue font-semibold underline">
            contact form
          </Link>
          . We may ask you to confirm your identity before deleting anything, and we will confirm
          when it is done.
        </p>
      </Section>

      <Section title="What is deleted">
        <Bullets
          items={[
            'Your sign-in account (email and password) — you will not be able to log in again.',
            'Your name, email address and phone number on your customer profile.',
            'Saved delivery addresses.',
            'Your cart and wishlist.',
            'Uploaded prescription files and their records.',
            'Eye-care records that are not part of an order.',
            'Notifications and the push-notification tokens of your devices.',
          ]}
        />
      </Section>

      <Section title="What we keep, and why">
        <p>
          Kenyan tax and accounting law requires us to keep records of sales. We therefore keep your{' '}
          <strong>orders, the items in them and their payment records</strong> (amounts, dates,
          payment references), but they are detached from your name and contact details and your
          customer record is anonymised (&ldquo;Deleted customer&rdquo;). We keep these records for
          as long as the law requires (currently at least five years) and then delete them.
        </p>
        <p>
          We also keep an internal record that the deletion took place, so we can show we acted on
          your request.
        </p>
      </Section>

      <Section title="Before you delete">
        <Bullets
          items={[
            'Download or note anything you want to keep, such as a copy of your prescription or order receipts.',
            'Deletion cannot be undone. You are welcome to create a new account later, but your old history will not be linked to it.',
          ]}
        />
        <p>
          More about how we handle personal data is in our{' '}
          <Link href="/privacy" className="text-brand-blue font-semibold underline">
            Privacy Policy
          </Link>
          .
        </p>
      </Section>
    </LegalPage>
  );
}
