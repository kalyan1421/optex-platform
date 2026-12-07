import { publicApi } from '@/lib/api-server';

/**
 * Staff-edited policy text (wave 4, `content_blocks`, migration 0088) for
 * Server Components. Returns the block's Markdown, or null when it is blank,
 * missing, or the API cannot be reached (e.g. at build time) — callers then
 * render their built-in copy, so an outage never blanks a policy page.
 */
export async function loadContentBlock(key) {
  try {
    const block = await publicApi({ revalidate: 300, tags: ['content-blocks'] }).content.get(key);
    const markdown = typeof block?.markdown === 'string' ? block.markdown : '';
    return markdown.trim() ? markdown : null;
  } catch {
    return null;
  }
}
