'use client';

/**
 * Shared error/feedback helpers for the admin pages.
 *
 * Before these, most pages caught a failed request with `console.error` and
 * rendered an empty table, which an operator reads as "there is no data"
 * rather than "the request failed". Every page now shows the failure inline
 * (with a retry) or as a toast for one-off actions.
 */

import { AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

/**
 * Staff-facing copy for the API's stable error `code`s (contract C7). The
 * server's own message is often written for a developer ("conditional update
 * matched 0 rows"); these say what happened and what to do next.
 *
 * Codes whose server message carries the specifics (which fields are
 * missing, which settings are invalid) keep that detail after the copy —
 * see {@link DETAIL_CODES}.
 */
export const ADMIN_ERROR_COPY: Record<string, string> = {
  ORDER_STATE_CHANGED:
    'This order was changed by someone else (or by the system) while you were looking at it. Refresh the page to see its current status, then try again.',
  NOT_IN_ATTENTION:
    'This payment is no longer in the "needs attention" list — it may already have been resolved. Refresh to see the current list.',
  ALREADY_RESOLVED: 'This item has already been resolved. Refresh to see the current list.',
  TOO_MANY_OPEN_COD_ORDERS:
    'This customer already has the maximum number of cash-on-delivery orders awaiting delivery. Deliver or collect one first, or take an online payment.',
  TOO_MANY_PENDING_ORDERS:
    'This customer already has the maximum number of unpaid orders. One must be paid or expire first.',
  STAFF_ACCOUNT:
    'That is a staff account. Staff sign-ins are managed from Staff (deactivate instead of deleting).',
  NOT_COD: 'This is not a cash-on-delivery order, so cash cannot be marked as collected.',
  ALREADY_PAID: 'This order has already been paid.',
  ORDER_NOT_PAYABLE: 'This order can no longer be paid — it is paid, cancelled or expired.',
  CONSULTATION_FINALISED:
    'This consultation has been finalised and can no longer be edited. Start an amendment to change it.',
  CONSULTATION_SUPERSEDED:
    'A newer version of this consultation exists. Open the latest version instead.',
  CONSULTATION_NOT_FINALISED: 'Finalise the consultation before issuing a prescription from it.',
  CONSULTATION_INCOMPLETE: 'The consultation is missing required clinical details.',
  NOT_CONSULTATION_AUTHOR: 'Only the doctor who wrote this consultation can change it.',
  AMENDMENT_IN_PROGRESS:
    'An amendment to this consultation is already in progress. Finish or discard it first.',
  NO_REFRACTION: 'Record the refraction before issuing a prescription.',
  PRESCRIPTION_EXISTS: 'A prescription has already been issued for this consultation.',
  PRESCRIPTION_REQUIRED: 'This lens type needs a prescription on the order line.',
  PRESCRIPTION_NOT_FOUND: 'That prescription could not be found for this customer.',
  INVALID_VALIDITY: 'The prescription validity period is not valid.',
  LENS_OPTION_UNAVAILABLE: 'That lens option is no longer available. Choose another one.',
  LENS_COATINGS_NEED_LENS: 'Coatings need a lens type other than "Frame only".',
  LENS_OPTION_CODE_TAKEN: 'Another lens option already uses that code. Pick a different code.',
  PICKUP_UNAVAILABLE: 'Branch pickup is switched off in delivery settings.',
  INVALID_SLOT_SETTINGS: 'Those appointment slot settings are not valid.',
  BRANCH_SCOPED_SETTING:
    'Your account is limited to one branch, so it can only change settings for that branch — not the shop-wide default.',
  PROMO_CODES_DISABLED:
    'Promo codes are switched off for customers (PROMO_CODES_ENABLED). Codes can still be prepared here.',
  NO_BRANCH: 'Your account is not assigned to a branch. Ask a Super Admin to assign one.',
  INVALID_RANGE: 'The date range is not valid — the start must be before the end.',
  RANGE_TOO_LONG: 'That date range is too long. Choose a shorter period.',
  EMPTY_NOTE: 'Please write a note before saving.',
};

/** Codes whose server message adds useful specifics after the copy. */
const DETAIL_CODES = new Set(['CONSULTATION_INCOMPLETE', 'INVALID_SLOT_SETTINGS']);

/** Fallback copy for a family of codes with no exact entry. */
function familyCopy(code: string): string | null {
  if (code.startsWith('CONSULTATION_'))
    return 'This consultation cannot be changed in its current state. Refresh and try again.';
  if (code.startsWith('PRESCRIPTION_'))
    return 'That prescription action is not allowed right now. Refresh and try again.';
  if (code.startsWith('LENS_')) return 'That lens choice is not valid. Check the lens options.';
  return null;
}

/** Friendly copy for an API error `code`, or null when there is none. */
export function adminErrorCopy(code: unknown, serverMessage?: string): string | null {
  if (typeof code !== 'string' || !code) return null;
  const copy = ADMIN_ERROR_COPY[code] ?? familyCopy(code);
  if (!copy) return null;
  if (DETAIL_CODES.has(code) && serverMessage && serverMessage !== code) {
    return `${copy} ${serverMessage}`;
  }
  return copy;
}

/** `message` off an unknown thrown value, without an `any`. */
export function errorMessage(e: unknown, fallback = 'Something went wrong'): string {
  // ApiError carries the stable `code`; map it before the raw message.
  if (e && typeof e === 'object' && 'code' in e) {
    const raw = e instanceof Error ? e.message : undefined;
    const copy = adminErrorCopy((e as { code?: unknown }).code, raw);
    if (copy) return copy;
  }
  if (e instanceof Error && e.message) return e.message;
  if (typeof e === 'string' && e) return e;
  return fallback;
}

/** Toast an API failure — for one-off actions (save, delete, status change). */
export function toastError(e: unknown, fallback = 'The request failed') {
  toast.error(errorMessage(e, fallback));
}

/** Inline banner for a section/page whose data failed to load. */
export function LoadError({
  message,
  onRetry,
  className = '',
}: {
  message: string | null;
  onRetry?: () => void;
  className?: string;
}) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className={`flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 ${className}`}
    >
      <AlertCircle className="h-4 w-4 shrink-0" />
      <span>{message}</span>
      {onRetry && (
        <Button variant="ghost" size="sm" onClick={onRetry} className="ml-auto">
          Retry
        </Button>
      )}
    </div>
  );
}

/** Save a CSV string the API returned as a file download. */
export function downloadCsv(csv: string, filename: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** `YYYY-MM-DD` for today, in the browser's local time — for export file names. */
export function todayStamp() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Simple Prev / Next pager for server-paginated lists. */
export function Pager({
  page,
  pageSize,
  total,
  onPage,
  disabled,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  disabled?: boolean;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize && page === 1) return null;
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  return (
    <div className="flex items-center justify-between pt-4 text-sm text-gray-500">
      <span>
        {first}–{last} of {total}
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </Button>
        <span>
          Page {page} of {totalPages}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
