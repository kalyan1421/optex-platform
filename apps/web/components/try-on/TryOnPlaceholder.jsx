/** Holds the studio's space while its code loads. */
export default function TryOnPlaceholder() {
  return (
    <div
      className="flex aspect-[4/3] w-full items-center justify-center rounded-[24px] bg-[#1A1A2E] text-white/80"
      role="status"
    >
      Loading virtual try-on…
    </div>
  );
}
