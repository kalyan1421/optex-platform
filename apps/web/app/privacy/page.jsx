import Link from 'next/link';
import { LegalPage, Section, Bullets } from '@/components/legal/LegalPage';
import { BUSINESS } from '@/lib/business';

export const metadata = {
  title: 'Privacy Policy | Optex Opticians',
  description:
    'How Optex Opticians collects, uses and protects your personal data under the Kenya Data Protection Act, 2019.',
  alternates: { canonical: '/privacy' },
};

const PROCESSORS = [
  ['Supabase', 'Database, sign-in and private file storage (including prescription uploads).'],
  ['Cloudflare', 'Hosting of this website and the connection to our ordering server.'],
  ['Vercel', 'Hosting of a second copy of this website.'],
  ['Render', 'Hosting of our ordering and payments server (API).'],
  ['Safaricom (M-Pesa)', 'Processing M-Pesa payments you authorise on your phone.'],
  ['Pesapal', 'Processing card and other payments on its hosted payment page.'],
  ["Africa's Talking", 'Sending SMS order updates and appointment reminders.'],
  ['Resend', 'Sending transactional emails (order confirmations, password resets).'],
  ['Google Firebase', 'Delivering push notifications to the Optex mobile app.'],
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated="25 December 2026"
      intro={
        <>
          <p>
            This policy explains how {BUSINESS.name} (&ldquo;Optex&rdquo;, &ldquo;we&rdquo;,
            &ldquo;us&rdquo;) collects, uses, shares and protects your personal data when you use
            our website, mobile app and branches, and the rights you have under the{' '}
            <strong>Kenya Data Protection Act, 2019</strong> (&ldquo;DPA&rdquo;) and the Data
            Protection (General) Regulations, 2021.
          </p>
          <p>
            <strong>Data controller:</strong> {BUSINESS.name}, {BUSINESS.address}. Contact us about
            anything in this policy at{' '}
            <a
              className="text-brand-blue font-semibold underline"
              href={`mailto:${BUSINESS.email}`}
            >
              {BUSINESS.email}
            </a>{' '}
            or {BUSINESS.phone}.
          </p>
        </>
      }
    >
      <Section title="1. The data we collect">
        <Bullets
          items={[
            <>
              <strong>Account and contact data</strong> — your name, email address, phone number and
              the delivery addresses you save.
            </>,
            <>
              <strong>Order and payment data</strong> — what you ordered, amounts, delivery or
              pickup choice, and payment references (for example an M-Pesa receipt number and the
              phone number that paid). We never see or store your M-Pesa PIN or full card number.
            </>,
            <>
              <strong>Health data (sensitive personal data)</strong> — prescriptions you upload, and
              the information you give in the eye-care form or at an appointment: your age, gender,
              eye-health history and prescription values.
            </>,
            <>
              <strong>Appointments</strong> — the branch, date and time you book and any notes you
              add.
            </>,
            <>
              <strong>Reviews and messages</strong> — product reviews and anything you send through
              the contact form.
            </>,
            <>
              <strong>Device and technical data</strong> — IP address, browser and device type, and,
              if you use the mobile app and allow notifications, a push-notification token.
            </>,
          ]}
        />
      </Section>

      <Section title="2. Health data and your consent">
        <p>
          Eye prescriptions and eye-health information are <strong>sensitive personal data</strong>{' '}
          under the DPA. We process them only with your <strong>explicit consent</strong>, which you
          give when you upload a prescription or submit the eye-care form, and only to prepare your
          lenses, carry out your eye test and provide aftercare. You can withdraw consent at any
          time by deleting an uploaded prescription from your profile or by contacting us; this does
          not affect processing already carried out, and we may then be unable to make prescription
          lenses for you.
        </p>
        <p>
          Prescription files are kept in private storage. Only you and authorised Optex staff can
          open them, through short-lived links issued after an ownership check.
        </p>
      </Section>

      <Section title="3. Why we use your data (purposes and lawful bases)">
        <Bullets
          items={[
            'To take, fulfil, deliver and support your orders — performance of our contract with you.',
            'To take payment and keep financial records — contract and legal obligation (including tax law).',
            'To book and remind you of appointments and give eye care — your consent (for health data) and contract.',
            'To send order, payment, delivery and appointment messages by SMS, email or push — contract.',
            'To keep the service secure, prevent fraud and fix problems — our legitimate interests.',
            'To send offers and news — only with your consent; you can opt out at any time.',
          ]}
        />
      </Section>

      <Section title="4. Who we share data with">
        <p>
          We do not sell your personal data. We share it only with service providers (&ldquo;data
          processors&rdquo;) who act on our instructions, and with authorities where the law
          requires it. Our processors are:
        </p>
        <ul className="divide-y divide-gray-100 rounded-[16px] border border-gray-100">
          {PROCESSORS.map(([name, purpose]) => (
            <li key={name} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:gap-4">
              <span className="text-brand-blue w-48 flex-shrink-0 font-bold">{name}</span>
              <span>{purpose}</span>
            </li>
          ))}
        </ul>
        <p>Couriers receive the name, phone number and address needed to deliver your order.</p>
      </Section>

      <Section title="5. Transfers outside Kenya">
        <p>
          Some of these providers store or process data on servers outside Kenya — for example, our
          database and file storage (Supabase) and our website and API hosting (Cloudflare, Vercel
          and Render). Where data leaves Kenya we rely on the safeguards required by sections 48 to
          50 of the DPA, including contractual data-protection commitments from each provider, and
          we transfer only what each provider needs. Health data is transferred only with your
          consent as described above.
        </p>
      </Section>

      <Section title="6. How long we keep data">
        <Bullets
          items={[
            'Account and contact data — while your account is open. When you delete your account it is erased or anonymised (see below).',
            'Prescriptions and eye-care records — while your account is open, unless you delete them sooner. Records linked to an order may be kept with that order.',
            'Orders, payments and invoices — for as long as Kenyan tax and accounting law requires (currently at least five years), but detached from your name and contact details once your account is deleted.',
            'Messages, logs and security records — for a limited period needed to resolve issues and keep the service secure.',
          ]}
        />
        <p>
          You can delete your account yourself at any time — see{' '}
          <Link href="/account-deletion" className="text-brand-blue font-semibold underline">
            Deleting your account
          </Link>{' '}
          for exactly what is deleted and what is retained.
        </p>
      </Section>

      <Section title="7. Your rights">
        <p>Under the DPA you have the right to:</p>
        <Bullets
          items={[
            'be informed about how your data is used (this policy);',
            'access the personal data we hold about you;',
            'correct inaccurate or incomplete data — you can edit your name and phone in your profile;',
            'have your data deleted, subject to the legal retention described above;',
            'object to processing, including direct marketing at any time;',
            'restrict processing in certain circumstances;',
            'receive your data in a portable format;',
            'withdraw consent you have given, including for health data.',
          ]}
        />
        <p>
          To exercise a right, email{' '}
          <a className="text-brand-blue font-semibold underline" href={`mailto:${BUSINESS.email}`}>
            {BUSINESS.email}
          </a>{' '}
          from the address on your account, or contact any branch. We will respond within the time
          limits set by the DPA and may need to confirm your identity first.
        </p>
      </Section>

      <Section title="8. Complaints">
        <p>
          If you are unhappy with how we handle your data, please contact us first so we can put it
          right. You also have the right to complain to the{' '}
          <strong>Office of the Data Protection Commissioner (ODPC)</strong> of Kenya — see{' '}
          <a
            className="text-brand-blue font-semibold underline"
            href="https://www.odpc.go.ke"
            rel="noopener noreferrer"
            target="_blank"
          >
            www.odpc.go.ke
          </a>{' '}
          for how to lodge a complaint.
        </p>
      </Section>

      <Section title="9. Cookies and local storage">
        <p>
          We use only what the site needs to work: sign-in cookies that keep you logged in, and your
          browser&apos;s local storage to remember a cart you build before signing in and the frames
          you are comparing. We do not use advertising cookies. If we enable Google Analytics to
          understand how the site is used, it will be configured not to store full IP addresses, and
          this policy will be updated.
        </p>
      </Section>

      <Section title="10. Security">
        <p>
          Data is encrypted in transit (HTTPS). Access to customer data is limited to staff who need
          it for their role, and privileged staff actions are recorded in an audit log. No system is
          perfectly secure; if a breach affecting your data occurs we will notify you and the ODPC
          as the DPA requires.
        </p>
      </Section>

      <Section title="11. Children">
        <p>
          Accounts are for adults. Eyewear and eye tests for children should be arranged by a parent
          or guardian, who provides the child&apos;s information with their consent.
        </p>
      </Section>

      <Section title="12. Changes to this policy">
        <p>
          We may update this policy. The date at the top shows the latest version; significant
          changes will be highlighted on the site or sent to you.
        </p>
      </Section>
    </LegalPage>
  );
}
