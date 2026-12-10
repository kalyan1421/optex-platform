'use client';

import { useState } from 'react';

/**
 * "Near me" for branch lists: asks the browser for a position once, on a
 * press, and keeps it only in memory. Nothing is sent anywhere; the list is
 * sorted on the device.
 */
export function useNearMe() {
  const [position, setPosition] = useState(null);
  const [status, setStatus] = useState('idle'); // idle | locating | ready | denied | unavailable

  function locate() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatus('unavailable');
      return;
    }
    setStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setStatus('ready');
      },
      (err) => setStatus(err?.code === 1 ? 'denied' : 'unavailable'),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  }

  function clear() {
    setPosition(null);
    setStatus('idle');
  }

  return { position, status, locate, clear };
}

export const NEAR_ME_MESSAGES = {
  locating: 'Finding your location…',
  denied: 'Location is off for this site, so the list is not sorted by distance.',
  unavailable: 'Could not get your location. Search by town instead.',
};
