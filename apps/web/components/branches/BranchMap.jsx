'use client';

import 'leaflet/dist/leaflet.css';
import React, { useEffect } from 'react';
import Link from 'next/link';
import { CircleMarker, MapContainer, Popup, TileLayer, useMap } from 'react-leaflet';
import { KENYA_CENTER, directionsUrl } from '../../lib/maps';

/**
 * OpenStreetMap branch map (Leaflet). Client-only — loaded through
 * `next/dynamic` with `ssr: false` from `BranchLocatorView`, because Leaflet
 * touches `window` at import time.
 *
 * Markers are `CircleMarker`s (vector, brand-coloured) rather than Leaflet's
 * default image pin, whose icon URLs break under bundlers and would need extra
 * static assets. Only branches with coordinates are passed in; the rest stay in
 * the list.
 *
 * Tiles come from the public OSM tile server, whose usage policy requires the
 * attribution shown in the corner. It is fine for a store locator's traffic; a
 * high-traffic launch should move to a paid/self-hosted tile provider.
 */

const BRAND_BLUE = '#2E3192';
const BRAND_RED = '#E53935';

/** Fits all markers on first render, then flies to the selected branch. */
function Viewport({ branches, selectedId }) {
  const map = useMap();

  useEffect(() => {
    if (branches.length === 0) return;
    if (branches.length === 1) {
      map.setView([branches[0].lat, branches[0].lng], 14);
      return;
    }
    map.fitBounds(
      branches.map((b) => [Number(b.lat), Number(b.lng)]),
      { padding: [32, 32], maxZoom: 13 },
    );
  }, [branches, map]);

  useEffect(() => {
    const selected = branches.find((b) => b.id === selectedId);
    if (selected) {
      map.flyTo([Number(selected.lat), Number(selected.lng)], Math.max(map.getZoom(), 14), {
        duration: 0.6,
      });
    }
  }, [selectedId, branches, map]);

  return null;
}

export default function BranchMap({ branches, selectedId, onSelect }) {
  return (
    <MapContainer
      center={KENYA_CENTER}
      zoom={6}
      scrollWheelZoom={false}
      className="h-[420px] w-full"
      style={{ zIndex: 0 }}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Viewport branches={branches} selectedId={selectedId} />
      {branches.map((b) => {
        const selected = b.id === selectedId;
        return (
          <CircleMarker
            key={b.id}
            center={[Number(b.lat), Number(b.lng)]}
            radius={selected ? 11 : 8}
            pathOptions={{
              color: '#ffffff',
              weight: 2,
              fillColor: selected ? BRAND_RED : BRAND_BLUE,
              fillOpacity: 1,
            }}
            eventHandlers={{ click: () => onSelect?.(b) }}
          >
            <Popup>
              <div className="min-w-[180px]">
                <p className="text-[13px] font-bold text-gray-900">{b.name}</p>
                {b.address && <p className="mt-0.5 text-[12px] text-gray-500">{b.address}</p>}
                <div className="mt-2 flex flex-wrap gap-3 text-[12px] font-semibold">
                  <a href={directionsUrl(b)} target="_blank" rel="noopener noreferrer">
                    Get directions
                  </a>
                  <Link href={`/appointments?branch=${b.id}`}>Book eye test</Link>
                </div>
              </div>
            </Popup>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
