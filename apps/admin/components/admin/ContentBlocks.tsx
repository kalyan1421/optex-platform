'use client';

/**
 * Editable storefront policy text (wave 4, `content_blocks`, migration 0088).
 * A plain Markdown textarea with a live preview — no WYSIWYG. The preview uses
 * the same sanitising renderer as the storefront (`@optex/validators`), so
 * what you see here is what customers see. Saving needs `content.write`;
 * every save is recorded in the audit log.
 *
 * An empty block means "use the page's built-in text".
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Save } from 'lucide-react';
import type { ContentBlock, ContentBlockKey } from '@optex/api-client';
import { renderMarkdown } from '@optex/validators';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { Skeleton } from '../ui/skeleton';
import { api } from '@/lib/api';
import { LoadError, errorMessage } from '@/lib/feedback';
import { toast } from 'sonner';

const STOREFRONT = (process.env.NEXT_PUBLIC_STOREFRONT_URL ?? '').replace(/\/+$/, '');

const BLOCKS: { key: ContentBlockKey; label: string; page: string; help: string }[] = [
  {
    key: 'returns',
    label: 'Returns policy',
    page: '/returns',
    help: 'Replaces the whole body of the Returns page. Use ## for section headings.',
  },
  {
    key: 'warranty',
    label: 'Warranty policy',
    page: '/warranty',
    help: 'Replaces the whole body of the Warranty page. Use ## for section headings.',
  },
  {
    key: 'delivery_notes',
    label: 'Delivery notes',
    page: '/delivery',
    help: 'Replaces the text below the delivery charges on the Delivery page. The fee and free-delivery threshold always come from Lenses & Delivery settings.',
  },
  {
    key: 'faq_extra',
    label: 'Extra FAQ entries',
    page: '/faq',
    help: 'Added after the built-in questions. Write each question as a "## Question" line followed by its answer.',
  },
];

const SYNTAX_HELP =
  '## Heading · **bold** · *italic* · - bullet · 1. numbered · [link text](https://…) — HTML is shown as plain text.';

export function ContentBlocks() {
  const [blocks, setBlocks] = useState<Record<string, ContentBlock>>({});
  const [active, setActive] = useState<ContentBlockKey>('returns');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const rows = await api.admin.contentBlocks.list();
      setBlocks(Object.fromEntries(rows.map((r) => [r.key, r])));
    } catch (e) {
      setLoadError(errorMessage(e, 'Could not load the policy text'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setDraft(blocks[active]?.markdown ?? '');
  }, [active, blocks]);

  const meta = BLOCKS.find((b) => b.key === active)!;
  const saved = blocks[active]?.markdown ?? '';
  const dirty = draft.trimEnd() !== saved;
  const preview = useMemo(() => renderMarkdown(draft), [draft]);

  async function save() {
    setSaving(true);
    try {
      const updated = await api.admin.contentBlocks.update(active, draft);
      setBlocks((prev) => ({ ...prev, [updated.key]: updated }));
      toast.success(`${meta.label} saved`);
    } catch (e) {
      toast.error(errorMessage(e, 'Could not save'));
    } finally {
      setSaving(false);
    }
  }

  function switchTo(key: ContentBlockKey) {
    if (dirty && !window.confirm('Discard unsaved changes?')) return;
    setActive(key);
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Policy pages</h2>
        <p className="mt-1 text-gray-500">
          Edit the Returns, Warranty and Delivery text and add FAQ entries. Leave a block empty to
          show the storefront&rsquo;s built-in text. Changes appear on the storefront within a few
          minutes and are recorded in the audit log.
        </p>
      </div>

      <LoadError message={loadError} onRetry={() => void load()} />

      <div className="flex flex-wrap gap-2" role="tablist">
        {BLOCKS.map((b) => (
          <button
            key={b.key}
            role="tab"
            aria-selected={active === b.key}
            onClick={() => switchTo(b.key)}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ${
              active === b.key ? 'bg-[#2E3192] text-white' : 'bg-gray-100 text-gray-700'
            }`}
          >
            {b.label}
            {blocks[b.key]?.markdown ? '' : ' (built-in)'}
          </button>
        ))}
      </div>

      {loading ? (
        <Skeleton className="h-80 w-full" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{meta.label}</CardTitle>
              <CardDescription>
                {meta.help}{' '}
                {STOREFRONT && (
                  <a
                    href={`${STOREFRONT}${meta.page}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#2E3192] underline"
                  >
                    View page
                  </a>
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Textarea
                aria-label={`${meta.label} (Markdown)`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                className="min-h-[360px] font-mono text-sm"
                maxLength={20000}
                placeholder="Empty: the storefront shows its built-in text."
              />
              <p className="text-xs text-gray-500">{SYNTAX_HELP}</p>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-gray-500">
                  {blocks[active]?.updatedAt
                    ? `Last saved ${new Date(blocks[active]!.updatedAt!).toLocaleString('en-KE')}`
                    : 'Never edited'}
                </span>
                <Button
                  onClick={() => void save()}
                  disabled={saving || !dirty}
                  className="bg-[#2E3192]"
                >
                  <Save className="mr-2 h-4 w-4" />
                  {saving ? 'Saving…' : 'Save'}
                </Button>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Preview</CardTitle>
            </CardHeader>
            <CardContent>
              {preview ? (
                <div
                  className="policy-preview space-y-3 text-sm leading-relaxed text-gray-700 [&_a]:text-[#2E3192] [&_a]:underline [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-[#2E3192] [&_h3]:font-bold [&_h4]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5"
                  // Safe: renderMarkdown escapes all input before adding its own tags.
                  dangerouslySetInnerHTML={{ __html: preview }}
                />
              ) : (
                <p className="text-sm text-gray-400">
                  Empty — the storefront shows its built-in text.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
