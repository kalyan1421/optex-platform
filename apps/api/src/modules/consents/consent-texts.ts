/**
 * Versioned consent wording (R5 clinic follow-ups).
 *
 * The TEXT lives here, keyed by version; the `consents` table (0084) stores
 * only which version a customer accepted and when. Changing the wording means
 * adding a new version at the end of the list — every customer is then asked
 * once more, and old rows still name the exact wording they accepted.
 *
 * OWNER TO CONFIRM: the wording below is a plain-language draft written for
 * launch, not reviewed by a lawyer.
 */

export const CONSENT_TYPES = ['health_data'] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

export interface ConsentText {
  type: ConsentType;
  version: string;
  title: string;
  /** Paragraphs, rendered in order. */
  body: string[];
  /** The label of the accept button / checkbox. */
  acceptLabel: string;
}

const HEALTH_DATA_2026_12_07: ConsentText = {
  type: 'health_data',
  version: '2026-12-07',
  title: 'Your eye-health information',
  body: [
    'To book an eye examination or keep a prescription on file, Optex Opticians needs to store health information about you: your prescriptions, eye-test results and anything you tell us about your eye health.',
    'Only our optometrists and the staff who prepare your spectacles can see it. We use it to look after your eyes and make your lenses, never for marketing, and we do not sell or share it.',
    'You can ask us for a copy, ask us to correct it, or delete your account at any time from your profile. Clinical records we are required to keep are retained as the law requires.',
  ],
  acceptLabel: 'I agree to Optex storing my eye-health information',
};

const VERSIONS: Record<ConsentType, ConsentText[]> = {
  health_data: [HEALTH_DATA_2026_12_07],
};

/** The version customers must accept now: the last entry of the type's list. */
export function currentConsent(type: ConsentType): ConsentText {
  const list = VERSIONS[type];
  return list[list.length - 1];
}

/** Whether a customer who accepted `acceptedVersions` must be asked again. */
export function needsConsent(type: ConsentType, acceptedVersions: readonly string[]): boolean {
  return !acceptedVersions.includes(currentConsent(type).version);
}

/** Whether the server refuses bookings/uploads without consent (HEALTH_CONSENT_REQUIRED=true). */
export function consentEnforced(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.HEALTH_CONSENT_REQUIRED ?? '').toLowerCase() === 'true';
}
