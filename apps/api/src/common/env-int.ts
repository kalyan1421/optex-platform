/** A positive integer from the environment, or `fallback` when unset/blank/invalid. */
export function positiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isInteger(n) && n > 0 ? n : fallback;
}
