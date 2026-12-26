/**
 * A new id for one customer action (`?requestId=`, migration 0110).
 *
 * Send the same id on every try of the same action: when the server did the
 * work but its answer was lost, the next try is recognised and changes nothing.
 * Drop the id only when an answer has said that it worked. A refusal does not
 * use it up.
 *
 * Not `crypto.randomUUID()`: browsers only offer that on https and localhost,
 * which leaves out a phone testing against a computer on the same Wi-Fi.
 */
export function newRequestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
