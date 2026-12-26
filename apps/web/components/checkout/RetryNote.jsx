/** A small part of the page did not load: says which, and loads it again. */
export default function RetryNote({ text, onRetry, busy = false }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[14px] border border-amber-200 bg-amber-50 px-4 py-3 text-[14px] text-amber-900"
    >
      <span>{text}</span>
      <button
        type="button"
        onClick={onRetry}
        disabled={busy}
        className="font-bold underline disabled:opacity-60"
      >
        {busy ? 'Trying…' : 'Try again'}
      </button>
    </div>
  );
}
