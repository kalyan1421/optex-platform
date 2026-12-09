/**
 * Rules for a prescription the customer types in themselves
 * (`POST /prescriptions/manual`, migration 0108).
 *
 * Kept free of Nest and Supabase so the unit suite can reach every edge case
 * without a database. The DTO checks each field on its own (type, range,
 * step); the rules here are the ones that span fields — an axis only means
 * something beside a cylinder, and PD comes either as one number or as one
 * per eye, never both.
 */

/** Ranges and steps, as written on a paper prescription. */
export const MANUAL_POWER_LIMITS = {
  sphere: { min: -20, max: 20, step: 0.25 },
  cyl: { min: -6, max: 6, step: 0.25 },
  axis: { min: 0, max: 180 },
  add: { min: 0, max: 4, step: 0.25 },
  pd: { min: 50, max: 80, step: 0.5 },
  pdPerEye: { min: 25, max: 40, step: 0.5 },
} as const;

/**
 * True when [value] sits on a [step] grid. Tolerant of binary floating point:
 * `-1.25 / 0.25` is exact, but `0.75 / 0.25` style sums built in a client can
 * drift by a few ulps and must not be rejected for it.
 */
export function isOnStep(value: number, step: number): boolean {
  if (!Number.isFinite(value) || step <= 0) return false;
  const ratio = value / step;
  return Math.abs(ratio - Math.round(ratio)) < 1e-6;
}

/** The fields the rules look at; every one may be absent. */
export interface ManualPowerInput {
  sphere_od?: number | null;
  sphere_os?: number | null;
  cyl_od?: number | null;
  cyl_os?: number | null;
  axis_od?: number | null;
  axis_os?: number | null;
  add_od?: number | null;
  add_os?: number | null;
  pd?: number | null;
  pd_od?: number | null;
  pd_os?: number | null;
}

const present = (v: number | null | undefined): v is number => v !== undefined && v !== null;

/**
 * Cross-field problems, in plain words a customer can act on. Empty when the
 * input is consistent.
 */
export function manualPrescriptionProblems(input: ManualPowerInput): string[] {
  const problems: string[] = [];

  for (const [eye, cyl, axis] of [
    ['right', input.cyl_od, input.axis_od],
    ['left', input.cyl_os, input.axis_os],
  ] as const) {
    const hasCyl = present(cyl) && cyl !== 0;
    if (hasCyl && !present(axis)) {
      problems.push(`Add the axis for your ${eye} eye. It goes with the cylinder (CYL).`);
    }
    if (!hasCyl && present(axis)) {
      problems.push(
        `Your ${eye} eye has an axis but no cylinder. Axis is only used with a cylinder (CYL).`,
      );
    }
  }

  const perEye = [input.pd_od, input.pd_os].filter(present).length;
  if (present(input.pd) && perEye > 0) {
    problems.push('Give your PD as one number or as one per eye, not both.');
  } else if (perEye === 1) {
    problems.push('Give the PD for both eyes, or one number for both.');
  }

  return problems;
}

/**
 * The `prescriptions` insert for a valid manual entry. A zero cylinder is
 * stored as no cylinder, so "CYL 0.00" and "no CYL" read back the same.
 */
export function manualPrescriptionRow(
  customerId: string,
  input: ManualPowerInput,
): Record<string, unknown> {
  const value = (v: number | null | undefined): number | null => (present(v) ? v : null);
  const cylOd = present(input.cyl_od) && input.cyl_od !== 0 ? input.cyl_od : null;
  const cylOs = present(input.cyl_os) && input.cyl_os !== 0 ? input.cyl_os : null;
  return {
    customer_id: customerId,
    source: 'manual',
    // Joins the same queue as uploads: an optician checks the numbers before
    // lenses are cut.
    status: 'pending',
    file_url: null,
    sphere_od: value(input.sphere_od),
    sphere_os: value(input.sphere_os),
    cyl_od: cylOd,
    cyl_os: cylOs,
    axis_od: cylOd === null ? null : value(input.axis_od),
    axis_os: cylOs === null ? null : value(input.axis_os),
    add_od: value(input.add_od),
    add_os: value(input.add_os),
    pd: value(input.pd),
    pd_od: value(input.pd_od),
    pd_os: value(input.pd_os),
  };
}
