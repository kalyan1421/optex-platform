'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  directionsUrl,
  distanceLabel,
  filterBranches,
  formatHoursLine,
  hasCoordinates,
  sortByDistance,
  todayHoursLine,
} from '../../lib/maps';
import LoadFailed from '@/components/support/LoadFailed';
import BranchSearchBar from './BranchSearchBar';
import { useBranches } from './useBranches';
import { useNearMe } from './useNearMe';

// Leaflet reads `window` at import time, so the map is client-only and loaded
// lazily — the branch list (the SEO-relevant part) never waits on it.
const BranchMap = dynamic(() => import('./BranchMap'), {
  ssr: false,
  loading: () => (
    <div className="flex h-[420px] animate-pulse items-center justify-center bg-gray-100">
      <p className="text-[13px] font-medium text-gray-400">Loading map…</p>
    </div>
  ),
});

function PinIcon({ className = 'h-4 w-4' }) {
  return (
    <svg className={className} fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z"
        clipRule="evenodd"
      />
    </svg>
  );
}

// ── Single branch card ────────────────────────────────────────────────────────
/**
 * Name, area, today's hours, then Book and Directions (phone audit R11). The
 * week's hours are one line under today's; the separate OpenStreetMap link is
 * gone (Directions already opens the visitor's maps app).
 */
function BranchCard({ branch, now, isSelected, onSelect, away }) {
  const mapped = hasCoordinates(branch);
  const today = todayHoursLine(branch.hours, now ?? undefined);
  const week = formatHoursLine(branch.hours);

  return (
    <article
      className={`w-full rounded-[18px] border p-4 transition-all duration-200 sm:p-5 ${
        isSelected
          ? 'border-brand-blue bg-blue-50 shadow-md'
          : 'hover:border-brand-blue/40 border-line bg-white hover:shadow-sm'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[16px] font-bold leading-tight text-gray-900">{branch.name}</h3>
          {(branch.town || away) && (
            <p className="text-ink-muted mt-1 text-[12px] font-semibold uppercase tracking-wider">
              {[branch.town, away].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        {mapped && (
          <button
            type="button"
            onClick={onSelect}
            aria-pressed={isSelected}
            className="text-brand-blue hover:border-brand-blue border-line flex min-h-[36px] flex-shrink-0 items-center gap-1 rounded-full border bg-white px-3 text-[12px] font-bold transition-colors"
          >
            <PinIcon className="text-danger h-3.5 w-3.5" />
            {isSelected ? 'On map' : 'Map'}
          </button>
        )}
      </div>

      {branch.address && (
        <p className="mt-3 flex items-start gap-2 text-[14px] leading-snug text-gray-600">
          <PinIcon className="text-danger mt-0.5 h-4 w-4 flex-shrink-0" />
          <span>{branch.address}</span>
        </p>
      )}

      {today && (
        <div className="mt-3 text-[14px]">
          <p
            className={`font-semibold ${today.startsWith('Open') ? 'text-green-700' : 'text-gray-600'}`}
          >
            {/* A stored page would say what was true on the day it was built. */}
            {now ? today : '\u00A0'}
          </p>
          {week && <p className="text-ink-muted mt-0.5 text-[12px]">{week}</p>}
        </div>
      )}

      {branch.phone && (
        <a
          href={`tel:${branch.phone.replace(/[\s()-]/g, '')}`}
          className="text-brand-blue mt-2 inline-flex min-h-[32px] items-center text-[14px] font-semibold hover:underline"
        >
          {branch.phone}
        </a>
      )}

      <div className="mt-4 flex gap-2">
        <Link
          href={`/appointments?branch=${branch.id}`}
          className="bg-brand-blue hover:bg-brand-blue-deep inline-flex h-11 flex-1 items-center justify-center rounded-full px-4 text-[14px] font-bold text-white transition-colors sm:flex-none sm:px-5"
        >
          Book eye test
        </Link>
        <a
          href={directionsUrl(branch)}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:border-brand-blue hover:text-brand-blue border-line inline-flex h-11 flex-1 items-center justify-center rounded-full border bg-white px-4 text-[14px] font-bold text-gray-700 transition-colors sm:flex-none"
        >
          Directions
        </a>
      </div>
    </article>
  );
}

/** In place of the list and map: still loading, could not load, or none. */
function NoBranches({ loading, failed, onRetry }) {
  if (failed) {
    return (
      <LoadFailed title="We could not load our branches" onRetry={onRetry} busy={loading}>
        Please try again in a moment, or{' '}
        <Link href="/contact" className="text-brand-blue font-semibold underline">
          contact us
        </Link>{' '}
        and we will tell you which branch is nearest.
      </LoadFailed>
    );
  }
  if (loading) {
    return (
      <p role="status" className="text-ink-muted py-16 text-center text-[14px]">
        Loading branches…
      </p>
    );
  }
  return (
    <p className="text-ink-muted py-16 text-center text-[14px]">
      There are no branches to show at the moment.{' '}
      <Link href="/contact" className="text-brand-blue font-semibold underline">
        Contact us
      </Link>{' '}
      and we will help you.
    </p>
  );
}

// ── View ─────────────────────────────────────────────────────────────────────
/**
 * Interactive half of the branch locator (audit F-13, F-18).
 *
 * Branches arrive as a prop from the Server Component in
 * `app/branch-locator/page.jsx`, so the list is in the HTML for crawlers. The
 * map is an OpenStreetMap/Leaflet view of every branch that has coordinates;
 * branches without coordinates are listed (with directions via their Maps
 * link) but not plotted — nothing is geocoded on the fly.
 *
 * @param {{ branches: object[] | null }} props Null when the server could not
 *   read them: then they are read here.
 */
export default function BranchLocatorView({ branches: initial }) {
  const { branches, loading, failed, reload } = useBranches(initial);
  const [now, setNow] = useState(null);
  useEffect(() => setNow(new Date()), []);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const mapRef = useRef(null);
  const nearMe = useNearMe();

  const filtered = useMemo(
    () => sortByDistance(filterBranches(branches, query), nearMe.position),
    [branches, query, nearMe.position],
  );

  // Memoised so the map only re-fits when the visible set actually changes.
  const mapped = useMemo(() => filtered.filter(hasCoordinates), [filtered]);

  function handleSelect(branch) {
    setSelectedId(branch.id);
    if (mapRef.current && window.matchMedia('(max-width: 1023px)').matches) {
      mapRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  const listOnlyCount = filtered.length - mapped.length;

  return (
    <div className="min-h-screen bg-white">
      {/* ── Hero ──────────────────────────────────────── */}
      <section className="relative overflow-hidden bg-[#1A1A2E] py-16 sm:py-20">
        <div className="bg-brand-blue/30 pointer-events-none absolute -left-20 -top-20 h-64 w-64 rounded-full blur-3xl" />
        <div className="pointer-events-none absolute -right-20 bottom-0 h-64 w-64 rounded-full bg-[#E53935]/20 blur-3xl" />

        <div className="relative mx-auto max-w-screen-xl px-4 text-center sm:px-8">
          <p className="mb-3 text-[12px] font-bold uppercase tracking-[0.25em] text-[#E53935]">
            OUR LOCATIONS
          </p>
          <h1 className="text-[36px] font-black leading-tight text-white sm:text-[50px]">
            Find an Optex Store Near You
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-[15px] font-medium leading-relaxed text-white/70">
            Discover your nearest Optex Opticians branch across Kenya. Walk in or book an eye test
            at a time that suits you.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-screen-xl px-4 py-12 sm:px-8 sm:py-16">
        {/* Search, Near me and count */}
        {branches.length > 0 && (
          <BranchSearchBar
            query={query}
            onQuery={setQuery}
            nearMe={nearMe}
            count={filtered.length}
            className="mb-8 w-full sm:max-w-[520px]"
          />
        )}

        {branches.length === 0 && <NoBranches loading={loading} failed={failed} onRetry={reload} />}

        <div className="flex flex-col gap-8 lg:flex-row lg:gap-10" hidden={branches.length === 0}>
          {/* ── Branch list ────────────── */}
          <div className="order-2 w-full flex-shrink-0 lg:order-1 lg:w-[400px] xl:w-[440px]">
            <div className="lg:scrollbar-thin space-y-3 lg:max-h-[calc(100vh-200px)] lg:overflow-y-auto lg:pr-1">
              {filtered.length === 0 ? (
                <div className="rounded-[18px] border border-dashed border-[#e5e7eb] bg-[#f8f9fa] px-6 py-12 text-center">
                  <p className="text-ink-muted text-[14px] font-semibold">
                    No branch matches that search.
                  </p>
                  <p className="text-ink-muted mt-1 text-[12px]">
                    Try a town name such as Nairobi or Kisii.
                  </p>
                </div>
              ) : (
                filtered.map((branch) => (
                  <BranchCard
                    key={branch.id}
                    branch={branch}
                    now={now}
                    isSelected={selectedId === branch.id}
                    onSelect={() => handleSelect(branch)}
                    away={distanceLabel(nearMe.position, branch)}
                  />
                ))
              )}
            </div>
          </div>

          {/* ── Map ──────────────────────── */}
          <div ref={mapRef} className="order-1 flex-1 lg:order-2">
            <div className="sticky top-6 overflow-hidden rounded-[24px] border border-[#e5e7eb] shadow-md">
              {mapped.length > 0 ? (
                <BranchMap
                  branches={mapped}
                  selectedId={selectedId}
                  onSelect={(b) => setSelectedId(b.id)}
                />
              ) : (
                <div className="flex h-[220px] flex-col items-center justify-center gap-2 bg-[#f8f9fa] px-6 text-center">
                  <PinIcon className="h-8 w-8 text-gray-300" />
                  <p className="text-[13px] font-semibold text-gray-500">
                    {filtered.length === 0
                      ? 'Nothing to show on the map for that search.'
                      : 'Map pins are coming soon.'}
                  </p>
                  {filtered.length > 0 && (
                    <p className="text-ink-muted text-[12px]">
                      Use “Directions” on any branch to open it in your maps app.
                    </p>
                  )}
                </div>
              )}
            </div>
            {mapped.length > 0 && listOnlyCount > 0 && (
              <p className="mt-3 text-[12px] text-gray-400">
                {listOnlyCount} branch{listOnlyCount !== 1 ? 'es are' : ' is'} not on the map yet —
                use “Directions” in the list.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
