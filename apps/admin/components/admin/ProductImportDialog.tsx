'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileUp, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { ProductImportReport } from '@optex/api-client';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { api } from '../../lib/api';
import { downloadCsv, errorMessage } from '@/lib/feedback';

/** Shown per list before "and N more". */
const ISSUE_LIMIT = 50;

/**
 * SPEC-12 B — product CSV import: download the template, pick a file, see the
 * dry-run report (per-row errors and warnings), then Commit. Commit is only
 * offered for a clean dry run of the same file, and the server re-validates:
 * one bad row means nothing is written.
 */
export function ProductImportDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ProductImportReport | null>(null);
  const [busy, setBusy] = useState<'template' | 'dry' | 'commit' | null>(null);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setFile(null);
    setReport(null);
    setError(null);
    setBusy(null);
  }

  async function template() {
    setBusy('template');
    try {
      downloadCsv(await api.dataTools.productImportTemplate(), 'optex-product-import-template.csv');
    } catch (e) {
      setError(errorMessage(e, 'Could not download the template'));
    } finally {
      setBusy(null);
    }
  }

  async function run(dryRun: boolean) {
    if (!file) return;
    setBusy(dryRun ? 'dry' : 'commit');
    setError(null);
    try {
      const res = await api.dataTools.importProducts(file, { dryRun });
      setReport(res);
      if (res.committed && res.result) {
        toast.success(
          `Imported: ${res.result.created} created, ${res.result.updated} updated` +
            (res.result.stockUnits ? `, ${res.result.stockUnits} stock units` : ''),
        );
        onImported();
        onOpenChange(false);
        reset();
      }
    } catch (e) {
      setError(errorMessage(e, dryRun ? 'The dry run failed' : 'The import failed'));
    } finally {
      setBusy(null);
    }
  }

  const clean =
    report !== null &&
    report.dryRun &&
    report.fileErrors.length === 0 &&
    report.errors.length === 0 &&
    report.summary.validRows > 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) reset();
        onOpenChange(v);
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import products from CSV</DialogTitle>
          <DialogDescription>
            Rows are matched by SKU: a new SKU creates a product, an existing one is updated (blank
            cells are left unchanged). Stock columns set opening stock for new products only.
            Nothing is saved until you commit, and one bad row stops the whole import.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <Label htmlFor="product-import-file">CSV file</Label>
              <Input
                id="product-import-file"
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setReport(null);
                  setError(null);
                }}
              />
            </div>
            <Button variant="outline" onClick={template} disabled={busy !== null}>
              {busy === 'template' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-2 h-4 w-4" />
              )}
              Template
            </Button>
          </div>

          <p className="text-xs text-gray-500">
            Columns: sku, name, slug, category (slug or name), gender (men, women, unisex, kids),
            shape, material, colour, price_kes, active (true/false), and optional
            stock_&lt;branch&gt; columns. A blank slug is made from the name.
          </p>

          {error && (
            <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">
              {error}
            </p>
          )}

          {report && (
            <div className="space-y-3" data-testid="import-report">
              <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                <Stat label="Rows" value={report.summary.totalRows} />
                <Stat label="New" value={report.summary.toCreate} />
                <Stat label="Updates" value={report.summary.toUpdate} />
                <Stat
                  label="Errors"
                  value={report.summary.invalidRows}
                  tone={report.summary.invalidRows ? 'bad' : undefined}
                />
              </div>
              {report.summary.stockUnits > 0 && (
                <p className="text-sm text-gray-600">
                  Opening stock: {report.summary.stockUnits} units.
                </p>
              )}

              {clean ? (
                <p className="flex items-center gap-2 text-sm text-green-700">
                  <CheckCircle2 className="h-4 w-4" /> No errors. Ready to commit.
                </p>
              ) : null}

              {report.fileErrors.length > 0 && (
                <IssueBox title="File problems" tone="bad">
                  {report.fileErrors.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </IssueBox>
              )}
              {report.errors.length > 0 && (
                <IssueBox title={`Rows with errors (${report.errors.length})`} tone="bad">
                  {report.errors.slice(0, ISSUE_LIMIT).map((e) => (
                    <li key={e.row}>
                      <span className="font-medium">
                        Line {e.row}
                        {e.sku ? ` (${e.sku})` : ''}:
                      </span>{' '}
                      {e.messages.join(' ')}
                    </li>
                  ))}
                  {report.errors.length > ISSUE_LIMIT && (
                    <li>…and {report.errors.length - ISSUE_LIMIT} more.</li>
                  )}
                </IssueBox>
              )}
              {report.warnings.length > 0 && (
                <IssueBox title={`Warnings (${report.warnings.length})`} tone="warn">
                  {report.warnings.slice(0, ISSUE_LIMIT).map((w) => (
                    <li key={w.row}>
                      <span className="font-medium">
                        Line {w.row} ({w.sku}):
                      </span>{' '}
                      {w.messages.join(' ')}
                    </li>
                  ))}
                </IssueBox>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => run(true)} disabled={!file || busy !== null}>
              {busy === 'dry' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <FileUp className="mr-2 h-4 w-4" />
              )}
              Dry run
            </Button>
            <Button
              onClick={() => run(false)}
              disabled={!clean || busy !== null}
              className="bg-[#141776] hover:bg-[#0f1258]"
            >
              {busy === 'commit' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Commit {clean ? `${report?.summary.validRows} rows` : ''}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'bad' }) {
  return (
    <div className="rounded-md border p-2">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`text-lg font-semibold ${tone === 'bad' ? 'text-red-600' : ''}`}>{value}</p>
    </div>
  );
}

function IssueBox({
  title,
  tone,
  children,
}: {
  title: string;
  tone: 'bad' | 'warn';
  children: React.ReactNode;
}) {
  return (
    <div
      className={`rounded-md border p-3 text-sm ${
        tone === 'bad'
          ? 'border-red-200 bg-red-50 text-red-800'
          : 'border-amber-200 bg-amber-50 text-amber-800'
      }`}
    >
      <p className="mb-1 flex items-center gap-2 font-medium">
        <AlertTriangle className="h-4 w-4" /> {title}
      </p>
      <ul className="max-h-60 list-disc space-y-0.5 overflow-y-auto pl-5">{children}</ul>
    </div>
  );
}
