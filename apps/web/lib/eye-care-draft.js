/**
 * The eye-care answers while a customer signs in. Health data, so: this tab
 * only (`sessionStorage`), removed as soon as it is read, and on sign-out.
 */
const KEY = 'optex_eye_care_draft';

export function saveEyeCareDraft(answers) {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(answers));
  } catch {
    // Storage is off in this browser: they fill the form in again.
  }
}

/** The saved answers, once, or null. */
export function takeEyeCareDraft() {
  try {
    const answers = JSON.parse(window.sessionStorage.getItem(KEY));
    clearEyeCareDraft();
    return answers;
  } catch {
    return null;
  }
}

export function clearEyeCareDraft() {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Storage is off: there is nothing to clear.
  }
}
