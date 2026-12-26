'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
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

/**
 * Account → My prescriptions (CR-01 R5): every prescription an Optex
 * optometrist issued to this customer after an eye test, newest first.
 * Uploaded prescriptions stay on the profile page's Vision Prescription Record.
 */
export default function MyPrescriptionsPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const issued = useLoad(
    user?.id ?? null,
    async () => (await api.issuedPrescriptions.list()) ?? [],
    'your prescriptions',
  );
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!authLoading && !user) router.push('/login?redirect=/profile/prescriptions');
  }, [authLoading, user, router]);

  if (authLoading || !user) return <PageLoading />;

  const patientName = user?.user_metadata?.full_name ?? null;

  return (
    <div className="min-h-screen bg-[#f4f6f8] pb-16 pt-[15px] sm:pb-24">
      <div className="site-container max-w-[820px]">
        <Link
          href="/profile"
          className="hover:text-brand-blue mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-gray-500"
        >
          <BackArrowIcon />
          Back to Account
        </Link>

        <div className="rounded-[24px] border border-gray-100 bg-white p-6 shadow-sm sm:rounded-[32px] sm:p-8">
          <h1 className="text-[20px] font-bold text-[#1a1a1a]">My prescriptions</h1>
          <p className="mb-6 text-[13px] text-gray-500">
            Prescriptions issued to you by our optometrists after an eye test.
          </p>

          {notice && (
            <p
              role="status"
              className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800"
            >
              {notice}
            </p>
          )}

          {issued.loading ? (
            <p className="text-ink-muted py-10 text-center text-sm">Loading prescriptions…</p>
          ) : !issued.data ? (
            <LoadFailed
              title="We could not load your prescriptions"
              onRetry={issued.reload}
              busy={issued.busy}
            >
              {issued.error}
            </LoadFailed>
          ) : issued.data.length === 0 ? (
            <div className="py-10 text-center">
              <p className="mb-1 text-sm font-medium text-gray-500">No prescriptions yet</p>
              <p className="mb-4 text-sm text-gray-400">
                After your eye test, the prescription your optometrist issues appears here.
              </p>
              <Link
                href="/appointments"
                className="bg-brand-blue inline-flex rounded-full px-5 py-2.5 text-sm font-bold text-white hover:bg-[#1e2461]"
              >
                Book an eye test
              </Link>
            </div>
          ) : (
            <ul className="flex flex-col gap-4">
              {issued.data.map((rx) => (
                <li key={rx.id} className="rounded-2xl border border-gray-100 p-5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[14px] font-bold text-[#1a1a1a]">
                      {rx.prescription_number}
                    </span>
                    <RxStatus rx={rx} />
                  </div>
                  <RxMeta rx={rx} />
                  <div className="my-4">
                    <RxTable rx={rx} />
                  </div>
                  <RxActions
                    rx={rx}
                    patientName={patientName}
                    showDetailLink
                    onPrintBlocked={() => setNotice('Allow pop-ups for this site to print.')}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
