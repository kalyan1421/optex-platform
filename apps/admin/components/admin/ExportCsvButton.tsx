'use client';

import { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { Button } from '../ui/button';
import { downloadCsv, todayStamp, toastError } from '@/lib/feedback';

/**
 * SPEC-12 B: "Export CSV" for an admin list. `fetchCsv` should call the
 * list's `/export` endpoint with the filters currently on screen; the server
 * applies the same branch scope as the list.
 */
export function ExportCsvButton({
  fetchCsv,
  name,
  label = 'Export CSV',
}: {
  fetchCsv: () => Promise<string>;
  /** File name stem, e.g. `optex-customers` → `optex-customers-2026-12-09.csv`. */
  name: string;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    try {
      downloadCsv(await fetchCsv(), `${name}-${todayStamp()}.csv`);
    } catch (e) {
      toastError(e, 'Export failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="outline" onClick={run} disabled={busy}>
      {busy ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        <Download className="mr-2 h-4 w-4" />
      )}
      {label}
    </Button>
  );
}
