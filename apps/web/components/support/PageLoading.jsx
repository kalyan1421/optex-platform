/** What an account page shows while it finds out who is signed in. */
export default function PageLoading({ children = 'Loading…' }) {
  return (
    <div
      role="status"
      className="text-ink-muted flex min-h-[60vh] flex-col items-center justify-center gap-4 text-[14px]"
    >
      <span
        aria-hidden="true"
        className="border-line border-t-brand-blue h-9 w-9 animate-spin rounded-full border-[3px]"
      />
      {children}
    </div>
  );
}
