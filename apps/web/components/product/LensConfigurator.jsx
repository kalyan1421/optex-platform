'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { api } from '@/lib/api';
import { kes } from '@/lib/money';
import { signInPath } from '@/lib/same-site-path';
import { useAuth } from '@/context/AuthContext';
import { Skeleton } from '@/components/ui/Skeleton';
import PrescriptionUpload from '@/components/prescriptions/PrescriptionUpload';

/**
 * "Choose your lenses" — the PDP lens configurator (migration 0058).
 *
 * Three steps: vision type → coatings → prescription (when the vision type
 * needs one: pick a saved prescription, upload one, or "I'll send it later").
 * Prices shown are the admin-set `lens_options` prices; the API re-prices
 * the choice from its ids when it lands in the cart and again in
 * `place_order`, so nothing shown here is trusted.
 *
 * Reports upward through `onChange({ selection, view, valid, lensPriceKes })`:
 *   selection — the ids sent to `POST /cart/items` as `lens`
 *   view      — a priced copy in the API's `LensSelection` shape (guest cart)
 * and through `onStatus('loading' | 'failed' | 'ready')`. Only 'ready' with a
 * `null` report means that no lenses are offered ("frame as sold", nothing is
 * rendered). A failed load says so: it used to look the same, and customers who
 * wanted lenses were sold a bare frame.
 */
const FONT = { fontFamily: 'var(--font-montserrat), sans-serif' };

function StepTitle({ n, children }) {
  return (
    <p className="text-brand-blue mb-[10px] text-[15px] font-semibold" style={FONT}>
      <span className="bg-brand-blue mr-[8px] inline-flex h-[22px] w-[22px] items-center justify-center rounded-full text-[12px] text-white">
        {n}
      </span>
      {children}
    </p>
  );
}

function optionPrice(priceKes) {
  return priceKes > 0 ? `+${kes(priceKes)}` : 'Included';
}

/**
 * `initial` (optional) preselects a previous choice — the cart's "Change
 * lenses" passes the line's current `lens` (API `LensSelection` shape). An
 * option that is no longer offered is simply not preselected.
 */
export default function LensConfigurator({ onChange, onStatus, initial = null }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const [status, setStatus] = useState('loading');
  const [loadRun, setLoadRun] = useState(0);
  const [options, setOptions] = useState([]);
  const [visionId, setVisionId] = useState('');
  const [coatingIds, setCoatingIds] = useState([]);
  // 'saved' | 'upload' | 'later'
  const [rxMode, setRxMode] = useState('');
  const [prescriptionId, setPrescriptionId] = useState('');
  const [prescriptions, setPrescriptions] = useState([]);

  useEffect(() => {
    let alive = true;
    setStatus('loading');
    api.lenses
      .listOptions()
      .then((rows) => {
        if (!alive) return;
        const list = rows ?? [];
        setOptions(list);
        const previous = list.find((o) => o.kind === 'vision' && o.id === initial?.vision?.id);
        const first = previous ?? list.find((o) => o.kind === 'vision');
        if (first) setVisionId(first.id);
        if (previous) {
          const offered = new Set(list.filter((o) => o.kind === 'coating').map((o) => o.id));
          setCoatingIds(
            (initial.coatings ?? []).map((c) => c.id).filter((cid) => offered.has(cid)),
          );
          if (initial.prescriptionId) {
            setRxMode('saved');
            setPrescriptionId(initial.prescriptionId);
          } else if (initial.prescriptionLater) {
            setRxMode('later');
          }
        }
        setStatus('ready');
      })
      .catch((err) => {
        console.error('Lens options load error:', err);
        if (alive) setStatus('failed');
      });
    return () => {
      alive = false;
    };
    // Seeds from `initial` when the options arrive; later prop changes must not
    // reset what the customer has picked since.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadRun]);

  useEffect(() => {
    onStatus?.(status);
    // onStatus is a stable setter in the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  useEffect(() => {
    if (!user) {
      setPrescriptions([]);
      return;
    }
    let alive = true;
    api.prescriptions
      .listMine()
      .then((rows) => alive && setPrescriptions(rows ?? []))
      .catch(() => alive && setPrescriptions([]));
    return () => {
      alive = false;
    };
  }, [user]);

  const visions = useMemo(() => options.filter((o) => o.kind === 'vision'), [options]);
  const coatings = useMemo(() => options.filter((o) => o.kind === 'coating'), [options]);
  const vision = visions.find((o) => o.id === visionId) ?? null;
  const isFrameOnly = vision?.code === 'frame_only';
  const needsRx = Boolean(vision?.requiresPrescription);

  // Coatings only apply to a lens.
  useEffect(() => {
    if (isFrameOnly && coatingIds.length > 0) setCoatingIds([]);
  }, [isFrameOnly, coatingIds.length]);

  // Default the prescription step sensibly: a saved one if there is one.
  useEffect(() => {
    if (!needsRx || rxMode) return;
    setRxMode(prescriptions.length > 0 ? 'saved' : 'later');
    if (prescriptions.length > 0) setPrescriptionId(prescriptions[0].id);
  }, [needsRx, rxMode, prescriptions]);

  useEffect(() => {
    if (!vision) {
      onChange?.(null);
      return;
    }
    const chosen = coatings.filter((c) => coatingIds.includes(c.id));
    const lensPriceKes = vision.priceKes + chosen.reduce((s, c) => s + c.priceKes, 0);
    const rxId = needsRx && rxMode !== 'later' ? prescriptionId || null : null;
    const later = needsRx && rxMode === 'later';
    const valid = !needsRx || later || Boolean(rxId);
    const priced = (o) => ({ id: o.id, code: o.code, name: o.name, priceKes: o.priceKes });
    onChange?.({
      valid,
      lensPriceKes,
      selection: {
        visionId: vision.id,
        coatingIds: chosen.map((c) => c.id),
        prescriptionId: rxId,
        prescriptionLater: later,
      },
      view: {
        vision: priced(vision),
        coatings: chosen.map(priced),
        requiresPrescription: needsRx,
        prescriptionId: rxId,
        prescriptionLater: later,
        lensPriceKes,
      },
    });
    // onChange is a stable setter in the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vision, coatings, coatingIds, needsRx, rxMode, prescriptionId]);

  if (status === 'loading') {
    return (
      <div key="loading" role="status" aria-label="Loading the lens choices" className="mb-[24px]">
        <Skeleton className="mb-[14px] h-[24px] w-[200px]" />
        <div className="grid grid-cols-1 gap-[8px] sm:grid-cols-2">
          <Skeleton className="h-[64px] rounded-[14px]" />
          <Skeleton className="h-[64px] rounded-[14px]" />
        </div>
      </div>
    );
  }
  if (status === 'failed') {
    return (
      <div
        key="failed"
        role="alert"
        data-testid="lens-options-failed"
        className="mb-[24px] rounded-[14px] border border-red-200 bg-red-50 p-[14px] text-[14px] text-red-700"
        style={FONT}
      >
        <p className="m-0 mb-[10px]">We could not load the lens choices for this frame.</p>
        <button
          type="button"
          onClick={() => setLoadRun((n) => n + 1)}
          className="bg-brand-blue rounded-full px-5 py-2 text-[14px] font-semibold text-white"
        >
          Try again
        </button>
      </div>
    );
  }
  if (visions.length === 0) return null;

  function toggleCoating(id) {
    setCoatingIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  const card = (selected) =>
    `flex cursor-pointer items-start gap-[10px] rounded-[14px] border p-[12px] transition-colors ${
      selected ? 'border-brand-blue bg-brand-blue/5' : 'border-[#D4D4D4] hover:border-brand-blue'
    }`;

  return (
    <section key="ready" aria-labelledby="lens-config-title" className="mb-[24px]">
      <h2
        id="lens-config-title"
        className="mb-[14px] text-[20px] font-bold text-[#1A1A2E]"
        style={FONT}
      >
        Choose your lenses
      </h2>

      <StepTitle n={1}>Lens type</StepTitle>
      <div role="radiogroup" className="mb-[18px] grid grid-cols-1 gap-[8px] sm:grid-cols-2">
        {visions.map((o) => (
          <label key={o.id} className={card(o.id === visionId)}>
            <input
              type="radio"
              name="lens-vision"
              value={o.id}
              checked={o.id === visionId}
              onChange={() => {
                setVisionId(o.id);
                setRxMode('');
              }}
              className="accent-brand-blue mt-[3px] h-[16px] w-[16px]"
            />
            <span className="flex-1" style={FONT}>
              <span className="text-brand-blue flex justify-between gap-2 text-[14px] font-semibold">
                <span>{o.name}</span>
                <span className="whitespace-nowrap">{optionPrice(o.priceKes)}</span>
              </span>
              {o.description && (
                <span className="mt-[2px] block text-[12px] leading-[17px] text-[#464652]">
                  {o.description}
                </span>
              )}
            </span>
          </label>
        ))}
      </div>

      {!isFrameOnly && coatings.length > 0 && (
        <>
          <StepTitle n={2}>Coatings (optional)</StepTitle>
          <div className="mb-[18px] grid grid-cols-1 gap-[8px] sm:grid-cols-2">
            {coatings.map((o) => (
              <label key={o.id} className={card(coatingIds.includes(o.id))}>
                <input
                  type="checkbox"
                  checked={coatingIds.includes(o.id)}
                  onChange={() => toggleCoating(o.id)}
                  className="accent-brand-blue mt-[3px] h-[16px] w-[16px]"
                />
                <span className="flex-1" style={FONT}>
                  <span className="text-brand-blue flex justify-between gap-2 text-[14px] font-semibold">
                    <span>{o.name}</span>
                    <span className="whitespace-nowrap">{optionPrice(o.priceKes)}</span>
                  </span>
                  {o.description && (
                    <span className="mt-[2px] block text-[12px] leading-[17px] text-[#464652]">
                      {o.description}
                    </span>
                  )}
                </span>
              </label>
            ))}
          </div>
        </>
      )}

      {needsRx && (
        <>
          <StepTitle n={isFrameOnly || coatings.length === 0 ? 2 : 3}>Your prescription</StepTitle>
          <div role="radiogroup" className="mb-[10px] flex flex-col gap-[8px]" style={FONT}>
            {user && prescriptions.length > 0 && (
              <label className={card(rxMode === 'saved')}>
                <input
                  type="radio"
                  name="lens-rx"
                  checked={rxMode === 'saved'}
                  onChange={() => {
                    setRxMode('saved');
                    setPrescriptionId(prescriptions[0]?.id ?? '');
                  }}
                  className="accent-brand-blue mt-[3px] h-[16px] w-[16px]"
                />
                <span className="text-brand-blue flex-1 text-[14px]">
                  Use a saved prescription
                  {rxMode === 'saved' && (
                    <select
                      aria-label="Saved prescription"
                      value={prescriptionId}
                      onChange={(e) => setPrescriptionId(e.target.value)}
                      className="mt-[8px] block w-full rounded-[10px] border border-[#D4D4D4] bg-white px-[10px] py-[8px] text-[13px]"
                    >
                      {prescriptions.map((p) => (
                        <option key={p.id} value={p.id}>
                          Uploaded{' '}
                          {new Date(p.created_at).toLocaleDateString('en-KE', {
                            timeZone: 'Africa/Nairobi',
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </option>
                      ))}
                    </select>
                  )}
                </span>
              </label>
            )}
            <label className={card(rxMode === 'upload')}>
              <input
                type="radio"
                name="lens-rx"
                checked={rxMode === 'upload'}
                onChange={() => {
                  setRxMode('upload');
                  setPrescriptionId('');
                }}
                className="accent-brand-blue mt-[3px] h-[16px] w-[16px]"
              />
              <span className="text-brand-blue flex-1 text-[14px]">
                Upload a prescription now
                {rxMode === 'upload' &&
                  (user ? (
                    <span className="mt-[8px] block">
                      {prescriptionId ? (
                        <span className="text-[13px] text-green-700">
                          Prescription uploaded — it will be attached to this order.
                        </span>
                      ) : (
                        <PrescriptionUpload
                          compact
                          onUploaded={(created) => {
                            setPrescriptions((prev) => [
                              created,
                              ...prev.filter((row) => row.id !== created.id),
                            ]);
                            setPrescriptionId(created.id);
                          }}
                        />
                      )}
                    </span>
                  ) : (
                    <span className="mt-[6px] block text-[13px] text-[#464652]">
                      <Link href={signInPath(pathname)} className="text-brand-blue underline">
                        Sign in
                      </Link>{' '}
                      to upload, or choose to send it later.
                    </span>
                  ))}
              </span>
            </label>
            <label className={card(rxMode === 'later')}>
              <input
                type="radio"
                name="lens-rx"
                checked={rxMode === 'later'}
                onChange={() => {
                  setRxMode('later');
                  setPrescriptionId('');
                }}
                className="accent-brand-blue mt-[3px] h-[16px] w-[16px]"
              />
              <span className="text-brand-blue flex-1 text-[14px]">
                I&apos;ll send it later
                <span className="mt-[2px] block text-[12px] text-[#464652]">
                  We&apos;ll contact you for it before your lenses are made.
                </span>
              </span>
            </label>
          </div>
        </>
      )}
    </section>
  );
}
