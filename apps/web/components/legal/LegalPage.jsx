import Link from 'next/link';
import { loadMainBranchHours } from '@/lib/branch-hours';
import { BUSINESS } from '@/lib/business';
import { formatHoursLine } from '@/lib/maps';

/**
 * Shared shell for the policy pages (privacy, terms, returns, delivery,
 * warranty, account deletion, FAQ) — the same dark hero and blue section
 * headings the existing policy pages already used, written once.
 */
export function LegalPage({ eyebrow = 'LEGAL', title, updated, intro, children }) {
  return (
    <div className="min-h-screen bg-white">
      <div className="bg-[#1A1A2E] px-4 py-16 text-white">
        <div className="mx-auto max-w-4xl">
          <p className="mb-3 text-[12px] font-bold uppercase tracking-[0.2em] text-[#E53935]">
            {eyebrow}
          </p>
          <h1 className="mb-3 text-4xl font-black">{title}</h1>
          {updated ? <p className="text-white/70">Last updated: {updated}</p> : null}
        </div>
      </div>
      <div className="mx-auto max-w-4xl space-y-10 px-4 py-12 text-[15px] leading-relaxed text-gray-700">
        {intro ? <div className="space-y-3">{intro}</div> : null}
        {children}
        <ContactBox />
      </div>
    </div>
  );
}

export function Section({ id, title, children }) {
  return (
    <section id={id} className="scroll-mt-28">
      <h2 className="text-brand-blue mb-4 text-[22px] font-black">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export function Bullets({ items }) {
  return (
    <ul className="space-y-2">
      {items.map((item, i) => (
        <li key={i} className="flex items-start gap-3">
          <span className="bg-brand-blue mt-2 h-1.5 w-1.5 flex-shrink-0 rounded-full" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

export async function ContactBox() {
  const hours = formatHoursLine(await loadMainBranchHours());
  return (
    <section className="rounded-[20px] bg-[#f8f9fa] p-6">
      <h2 className="text-brand-blue mb-2 text-[18px] font-black">Contact us</h2>
      <p>
        {BUSINESS.name}, {BUSINESS.address}.
        <br />
        Email:{' '}
        <a className="text-brand-blue font-semibold underline" href={`mailto:${BUSINESS.email}`}>
          {BUSINESS.email}
        </a>{' '}
        · Phone:{' '}
        <a className="text-brand-blue font-semibold underline" href={BUSINESS.phoneHref}>
          {BUSINESS.phone}
        </a>
        <br />
        {hours ? <>Krishna Park is open {hours}. </> : null}
        <Link href="/branch-locator" className="text-brand-blue font-semibold underline">
          Opening hours of every branch
        </Link>
        <br />
        You can also use our{' '}
        <Link href="/contact" className="text-brand-blue font-semibold underline">
          contact form
        </Link>
        .
      </p>
    </section>
  );
}
