/**
 * Opens a short-lived signed URL (scan or prescription PDF) in a new tab.
 *
 * The tab is opened synchronously inside the click, before the API call, so
 * popup blockers treat it as user-initiated; it is pointed at the signed URL
 * once the API answers (60 s validity, so it is used straight away).
 */
import type { SignedFileUrl } from '@optex/api-client';
import { toastError } from '@/lib/feedback';

export async function openSignedFile(
  fetcher: () => Promise<SignedFileUrl>,
  failure: string,
): Promise<void> {
  const win = window.open('', '_blank');
  try {
    const { url } = await fetcher();
    if (win) {
      win.opener = null;
      win.location.href = url;
    } else {
      window.location.href = url;
    }
  } catch (e) {
    win?.close();
    toastError(e, failure);
  }
}
