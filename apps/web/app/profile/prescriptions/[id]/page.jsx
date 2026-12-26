'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { formatPlain } from '@/lib/prescription-print';
import {
  RxActions,
  RxMeta,
  RxStatus,
  RxTable,
} from '@/components/prescriptions/IssuedPrescriptionCard';
import LoadFailed from '@/components/support/LoadFailed';
import PageLoading from '@/components/support/PageLoading';
import { useLoad } from '@/components/support/useLoad';

const BackArrowIcon = () => (
  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
  </svg>
);

/** One issued prescription, with print and "use this prescription". */
export default function PrescriptionDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const found = useLoad(
    user && id ? `${user.id}|${id}` : null,
    async () => {
      try {
        return await api.issuedPrescriptions.get(String(id));
      } catch (err) {
        // Trying again cannot help: say that it is not there.
        if (err?.status === 404) return null;
        throw err;
      }
    },
    'the prescription',
  );
  const rx = found.data;
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!authLoading && !user) router.push(`/login?redirect=/profile/prescriptions/${id}`);
  }, [authLoading, user, router, id]);

  if (authLoading || !user) return <PageLoading />;

  return (
    <div className="min-h-screen bg-[#f4f6f8] pb-16 pt-[15px] sm:pb-24">
      <div className="site-container max-w-[820px]">
        <Link
          href="/profile/prescriptions"
          className="hover:text-brand-blue mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-gray-500"
        >
          <BackArrowIcon />
          My prescriptions
        </Link>

        <div className="rounded-[24px] border border-gray-100 bg-white p-6 shadow-sm sm:rounded-[32px] sm:p-8">
          {found.loading ? (
            <p className="text-ink-muted py-10 text-center text-sm">Loading prescription…</p>
          ) : rx === undefined ? (
            <LoadFailed
              title="We could not load this prescription"
              onRetry={found.reload}
              busy={found.busy}
            >
              {found.error}
            </LoadFailed>
          ) : rx === null ? (
            <p role="alert" className="py-10 text-center text-sm font-medium text-gray-600">
              We could not find that prescription. All of yours are under “My prescriptions” above.
            </p>
          ) : (
            <>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h1 className="font-mono text-[20px] font-bold text-[#1a1a1a]">
                  {rx.prescription_number}
                </h1>
                <RxStatus rx={rx} />
              </div>
              {rx.patient_name && (
                <p className="text-[14px] font-semibold text-[#1a1a1a]">{rx.patient_name}</p>
              )}
              <RxMeta rx={rx} />
              <div className="my-6">
                <RxTable rx={rx} />
              </div>
              <dl className="mb-6 grid gap-3 text-[14px] sm:grid-cols-3">
                <div>
                  <dt className="text-[12px] font-bold uppercase tracking-wide text-gray-400">
                    Binocular PD
                  </dt>
                  <dd>{rx.pd ? `${formatPlain(rx.pd, 1)} mm` : '—'}</dd>
                </div>
                <div>
                  <dt className="text-[12px] font-bold uppercase tracking-wide text-gray-400">
                    Visual acuity (R / L)
                  </dt>
                  <dd>
                    {rx.va_od ?? '—'} / {rx.va_os ?? '—'}
                  </dd>
                </div>
              </dl>
              {rx.recommendations && (
                <div className="mb-6">
                  <h2 className="mb-1 text-[12px] font-bold uppercase tracking-wide text-gray-400">
                    Recommendations
                  </h2>
                  <p className="whitespace-pre-wrap text-[14px] text-gray-700">
                    {rx.recommendations}
                  </p>
                </div>
              )}
              {rx.superseded_at && (
                <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  Your optometrist amended this prescription. Use the newer one in your list.
                </p>
              )}
              {notice && (
                <p role="status" className="mb-4 text-sm text-amber-800">
                  {notice}
                </p>
              )}
              <RxActions
                rx={rx}
                patientName={rx.patient_name}
                onPrintBlocked={() => setNotice('Allow pop-ups for this site to print.')}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
