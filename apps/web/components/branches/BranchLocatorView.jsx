'use client';

import React, { useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { directionsUrl, formatHours, hasCoordinates, osmDirectionsUrl } from '../../lib/maps';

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

// ── Opening hours (branches.hours jsonb: { mon: ["09:00","18:00"], sun: null }) ─
function HoursDisplay({ hours }) {
  const rows = formatHours(hours);
  if (rows.length === 0) return null;
  return (
    <div className="space-y-0.5">
      {rows.map(({ label, value }) => (
        <div key={label} className="flex items-start gap-2 text-[12.5px] text-gray-500">
          <span className="w-16 flex-shrink-0 font-semibold text-gray-700">{label}</span>
          <span>{value}</span>
        </div>
      ))}
    </div>
  );
}

// ── Single branch card ────────────────────────────────────────────────────────
function BranchCard({ branch, isSelected, onSelect }) {
  const mapped = hasCoordinates(branch);
  const osm = osmDirectionsUrl(branch);

  return (
    <article
      className={`w-full rounded-[18px] border p-5 transition-all duration-200 ${
        isSelected
          ? 'border-brand-blue bg-blue-50 shadow-md'
          : 'hover:border-brand-blue/40 border-[#e5e7eb] bg-white hover:shadow-sm'
      }`}
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-bold leading-tight text-gray-900">{branch.name}</h3>
          {branch.town && (
            <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
              {branch.town}
            </p>
          )}
        </div>
        {mapped && (
          <button
            type="button"
            onClick={onSelect}
            aria-pressed={isSelected}
            className="text-brand-blue hover:border-brand-blue flex flex-shrink-0 items-center gap-1 rounded-full border border-[#e5e7eb] bg-white px-3 py-1 text-[11px] font-bold transition-colors"
          >
            <PinIcon className="h-3.5 w-3.5 text-[#E53935]" />
            {isSelected ? 'On map' : 'Show on map'}
          </button>
        )}
      </div>

      {branch.address && (
        <div className="mb-2 flex items-start gap-2 text-[13px] text-gray-600">
          <PinIcon className="mt-0.5 h-4 w-4 flex-shrink-0 text-[#E53935]" />
          <span>{branch.address}</span>
        </div>
      )}

      {branch.phone && (
        <div className="mb-3 flex items-center gap-2 text-[13px]">
          <svg
            className="h-4 w-4 flex-shrink-0 text-gray-400"
            fill="currentColor"
            viewBox="0 0 20 20"
            aria-hidden="true"
          >
            <path d="M2 3a1 1 0 011-1h2.153a1 1 0 01.986.836l.74 4.435a1 1 0 01-.54 1.06l-1.548.773a11.037 11.037 0 006.105 6.105l.774-1.548a1 1 0 011.059-.54l4.435.74a1 1 0 01.836.986V17a1 1 0 01-1 1h-2C7.82 18 2 12.18 2 5V3z" />
          </svg>
          <a
            href={`tel:${branch.phone.replace(/[\s()-]/g, '')}`}
            className="text-brand-blue font-semibold hover:underline"
          >
            {branch.phone}
          </a>
        </div>
      )}

      {branch.hours && (
        <div className="mb-4 flex items-start gap-2">
          <svg
            className="mt-0.5 h-4 w-4 flex-shrink-0 text-gray-400"
            fill="currentColor"
            viewBox="0 0 20 20"
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z"
              clipRule="evenodd"
            />
          </svg>
          <HoursDisplay hours={branch.hours} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={`/appointments?branch=${branch.id}`}
          className="bg-brand-blue inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-[12px] font-bold text-white shadow transition-all hover:bg-[#1e2361] hover:shadow-md active:scale-95"
        >
          <svg
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
            />
          </svg>
          Book eye test here
        </Link>
        <a
          href={directionsUrl(branch)}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:border-brand-blue hover:text-brand-blue inline-flex items-center gap-1.5 rounded-full border border-[#e5e7eb] bg-white px-4 py-2 text-[12px] font-bold text-gray-700 transition-colors"
        >
          Get directions
        </a>
        {osm && (
          <a
            href={osm}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-brand-blue text-[11px] font-semibold text-gray-400 underline-offset-2 hover:underline"
          >
            OpenStreetMap
          </a>
        )}
      </div>
    </article>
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
 */
export default function BranchLocatorView({ branches = [] }) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const mapRef = useRef(null);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return branches;
    return branches.filter((b) =>
      [b.name, b.town, b.address].some((v) => v && String(v).toLowerCase().includes(term)),
    );
  }, [branches, query]);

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
        {/* Search + count */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <label className="relative w-full sm:w-[360px]">
            <span className="sr-only">Search branches by name or town</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by branch or town (e.g. Kisumu)"
              className="focus:border-brand-blue w-full rounded-full border border-[#e5e7eb] bg-[#f8f9fa] px-5 py-2.5 text-[13px] outline-none"
            />
          </label>
          <p className="text-[13px] font-semibold text-gray-500">
            {`${filtered.length} location${filtered.length !== 1 ? 's' : ''} found`}
          </p>
        </div>

        <div className="flex flex-col gap-8 lg:flex-row lg:gap-10">
          {/* ── Branch list ────────────── */}
          <div className="order-2 w-full flex-shrink-0 lg:order-1 lg:w-[400px] xl:w-[440px]">
            <div className="lg:scrollbar-thin space-y-3 lg:max-h-[calc(100vh-200px)] lg:overflow-y-auto lg:pr-1">
              {filtered.length === 0 ? (
                <div className="rounded-[18px] border border-dashed border-[#e5e7eb] bg-[#f8f9fa] px-6 py-12 text-center">
                  <p className="text-[14px] font-semibold text-gray-400">
                    {branches.length === 0
                      ? 'No active branches found.'
                      : 'No branch matches that search.'}
                  </p>
                  <p className="mt-1 text-[12px] text-gray-400">
                    {branches.length === 0
                      ? 'Please check back soon.'
                      : 'Try a town name such as Nairobi or Kisii.'}
                  </p>
                </div>
              ) : (
                filtered.map((branch) => (
                  <BranchCard
                    key={branch.id}
                    branch={branch}
                    isSelected={selectedId === branch.id}
                    onSelect={() => handleSelect(branch)}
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
                    Map pins are coming soon.
                  </p>
                  <p className="text-[12px] text-gray-400">
                    Use “Get directions” on any branch to open it in your maps app.
                  </p>
                </div>
              )}
            </div>
            {mapped.length > 0 && listOnlyCount > 0 && (
              <p className="mt-3 text-[12px] text-gray-400">
                {listOnlyCount} branch{listOnlyCount !== 1 ? 'es are' : ' is'} not on the map yet —
                use “Get directions” in the list.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
