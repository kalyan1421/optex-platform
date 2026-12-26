/**
 * Opens a file whose address has to be asked for first.
 *
 * The tab is opened before the wait: a browser only lets a page open one right
 * after a tap, and Safari blocked it without a word once the address came back.
 *
 * @param {() => Promise<string>} getUrl
 */
export async function openFile(getUrl) {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  try {
    const url = await getUrl();
    if (tab) tab.location.replace(url);
    else window.location.assign(url);
  } catch (err) {
    tab?.close();
    throw err;
  }
}
