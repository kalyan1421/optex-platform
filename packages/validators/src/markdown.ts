/**
 * A deliberately small, safe Markdown renderer for staff-edited policy text
 * (wave 4, `content_blocks`, migration 0088). Shared by the storefront (which
 * renders it) and the admin editor (live preview), so both show the same thing.
 *
 * Safety model: the WHOLE input is HTML-escaped first (& < > " '), then a
 * fixed set of Markdown constructs is turned into a fixed set of tags. No
 * attribute other than a vetted `href` is ever written, so no raw HTML, event
 * handler, style or script can come through. Link targets must be http(s),
 * mailto:, tel: or a site-relative path; anything else (javascript:, data:)
 * renders as plain text.
 *
 * Supported: `#`/`##`/`###` headings (rendered one level down, h2–h4, because
 * the page already owns the h1), paragraphs, `-`/`*` bullet lists, `1.`
 * numbered lists, `**bold**`, `*italic*`/`_italic_`, `` `code` ``,
 * `[text](url)`, and a hard line break for a line ending in two spaces.
 */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Href allow-list, applied to the already-escaped URL text. */
const SAFE_HREF = /^(https?:\/\/[^\s]+|mailto:[^\s]+|tel:[+\d][\d\s-]*|\/(?!\/)[^\s]*)$/i;

/** Bold and italic on escaped text. */
function emphasis(s: string): string {
  return s
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*([^*\s][^*]*)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_([^_\s][^_]*)_(?!\w)/g, '$1<em>$2</em>');
}

/** Inline formatting on an escaped line. */
function inline(escaped: string): string {
  // Code spans and links become placeholders first, so emphasis can never
  // reach inside a code span or an href.
  const held: string[] = [];
  const hold = (html: string) => {
    held.push(html);
    return `\u0000${held.length - 1}\u0000`;
  };
  let out = escaped.replace(/`([^`]+)`/g, (_m, code: string) => hold(`<code>${code}</code>`));
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, text: string, url: string) => {
    // `&amp;` inside the URL is the escaped form of `&` and is valid in an href.
    if (!SAFE_HREF.test(url)) return text;
    const label = emphasis(text);
    return hold(
      /^https?:\/\//i.test(url)
        ? `<a href="${url}" rel="noopener noreferrer nofollow" target="_blank">${label}</a>`
        : `<a href="${url}">${label}</a>`,
    );
  });
  out = emphasis(out);
  // eslint-disable-next-line no-control-regex
  return out.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => held[Number(i)]);
}

type Block =
  | { kind: 'h'; level: number; text: string }
  | { kind: 'p'; lines: string[] }
  | { kind: 'ul' | 'ol'; items: string[] };

function parseBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  // Held in an object so TypeScript does not narrow it across `flush()`.
  const st: { cur: Block | null } = { cur: null };
  const flush = () => {
    if (st.cur) blocks.push(st.cur);
    st.cur = null;
  };
  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    // Keep a two-space hard break marker; drop other trailing whitespace.
    const line = / {2,}$/.test(raw) ? `${raw.trimEnd()}  ` : raw.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      flush();
      continue;
    }
    const heading = /^(#{1,3})\s+(.+?)\s*#*$/.exec(trimmed);
    if (heading) {
      flush();
      blocks.push({ kind: 'h', level: heading[1].length + 1, text: heading[2] });
      continue;
    }
    const bullet = /^[-*+]\s+(.+)$/.exec(trimmed);
    const numbered = /^\d{1,3}[.)]\s+(.+)$/.exec(trimmed);
    const item = bullet ?? numbered;
    if (item) {
      const kind = bullet ? 'ul' : 'ol';
      if (st.cur?.kind !== kind) {
        flush();
        st.cur = { kind, items: [] };
      }
      const list = st.cur as { items: string[] };
      list.items.push(item[1]);
      continue;
    }
    const cur = st.cur;
    if (cur && cur.kind !== 'p' && cur.kind !== 'h') {
      // An indented line continues the previous list item.
      if (/^\s{2,}/.test(raw) && cur.items.length) {
        cur.items[cur.items.length - 1] += ` ${trimmed}`;
        continue;
      }
      flush();
    }
    if (!st.cur) st.cur = { kind: 'p', lines: [] };
    (st.cur as { lines: string[] }).lines.push(line.replace(/^\s+/, ''));
  }
  flush();
  return blocks;
}

/** Renders Markdown to sanitised HTML (see the module comment for the rules). */
export function renderMarkdown(markdown: string | null | undefined): string {
  if (!markdown || !markdown.trim()) return '';
  // NUL is the placeholder marker in `inline`; it has no business in text.
  // eslint-disable-next-line no-control-regex
  return parseBlocks(markdown.replace(/\u0000/g, ''))
    .map((b) => {
      if (b.kind === 'h') return `<h${b.level}>${inline(escapeHtml(b.text))}</h${b.level}>`;
      if (b.kind === 'p') {
        const body = b.lines
          .map((l, i) => {
            const hard = l.endsWith('  ') && i < b.lines.length - 1;
            return inline(escapeHtml(l.trimEnd())) + (hard ? '<br>' : '');
          })
          .join('\n');
        return `<p>${body}</p>`;
      }
      const items = b.items.map((t) => `<li>${inline(escapeHtml(t))}</li>`).join('');
      return `<${b.kind}>${items}</${b.kind}>`;
    })
    .join('\n');
}

/** Markdown reduced to plain text (for JSON-LD and meta descriptions). */
export function markdownToPlainText(markdown: string | null | undefined): string {
  if (!markdown) return '';
  return markdown
    .replace(/\r\n?/g, '\n')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*+]|\d{1,3}[.)])\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|\*|_|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface FaqEntry {
  question: string;
  /** The answer as Markdown (render with {@link renderMarkdown}). */
  answer: string;
}

/**
 * Extra FAQ entries are written as one `## Question` heading (any of #, ##,
 * ###) followed by its answer. Text before the first heading is ignored;
 * a heading with no answer is dropped.
 */
export function parseFaqMarkdown(markdown: string | null | undefined): FaqEntry[] {
  if (!markdown) return [];
  const entries: FaqEntry[] = [];
  let q: string | null = null;
  let body: string[] = [];
  const push = () => {
    const answer = body.join('\n').trim();
    if (q && answer) entries.push({ question: q, answer });
  };
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const h = /^#{1,3}\s+(.+?)\s*#*$/.exec(line.trim());
    if (h) {
      push();
      q = h[1];
      body = [];
    } else if (q) {
      body.push(line);
    }
  }
  push();
  return entries;
}
