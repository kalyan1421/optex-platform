import UnsubscribeNewsletter from './UnsubscribeNewsletter';

/**
 * Newsletter unsubscribe landing page (SPEC-12 D). The link in every
 * newsletter email points here with `?token=`; the page calls
 * `GET /api/newsletter/unsubscribe` from the browser, so a mail scanner that
 * only fetches the HTML does not unsubscribe anyone.
 */
export const metadata = {
  title: 'Unsubscribe | Optex Opticians',
  robots: { index: false, follow: false },
};

export default async function NewsletterUnsubscribePage(props) {
  const searchParams = (await props.searchParams) ?? {};
  const token = typeof searchParams.token === 'string' ? searchParams.token : '';
  return (
    <section className="flex w-full justify-center px-6 py-16 sm:py-24">
      <div className="w-full max-w-[560px] rounded-[24px] border border-gray-100 bg-white p-8 text-center shadow-sm sm:p-10">
        <h1 className="mb-4 text-[24px] font-bold text-[#1a1a1a] sm:text-[28px]">Newsletter</h1>
        <UnsubscribeNewsletter token={token} />
      </div>
    </section>
  );
}
