'use client';

/**
 * SPEC-12 E — editable text of customer SMS, email and push messages
 * (`notification_templates`, migration 0104). Pick a message on the left, edit
 * it on the right with a live preview rendered by the API from sample data.
 *
 * The API refuses to save a variable the message cannot fill or an SMS over
 * 459 characters (3 segments); the preview shows the same problems before
 * saving. Senders pick up a change within 60 seconds. Every save is recorded
 * in the audit log. Permission `notifications.templates`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { toast } from 'sonner';
import type {
  NotificationTemplate,
  NotificationTemplateChannel,
  NotificationTemplatePreview,
} from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Skeleton } from '../ui/skeleton';
import { api } from '@/lib/api';
import { LoadError, errorMessage } from '@/lib/feedback';

const CHANNEL_LABEL: Record<NotificationTemplateChannel, string> = {
  sms: 'SMS',
  email: 'Email',
  push: 'App / push',
};

const SMS_LIMIT = 459;

const id = (t: { key: string; channel: NotificationTemplateChannel }) => `${t.key}:${t.channel}`;

export function NotificationTemplates() {
  const [templates, setTemplates] = useState<NotificationTemplate[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [preview, setPreview] = useState<NotificationTemplatePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const rows = await api.admin.notificationTemplates.list();
      setTemplates(rows);
      setActiveId((current) => current ?? (rows[0] ? id(rows[0]) : null));
    } catch (e) {
      setLoadError(errorMessage(e, 'Could not load the message templates'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const active = useMemo(
    () => templates.find((t) => id(t) === activeId) ?? null,
    [templates, activeId],
  );

  useEffect(() => {
    setSubject(active?.subject ?? '');
    setBody(active?.body ?? '');
  }, [active]);

  const dirty =
    !!active && (body !== active.body || (subject || null) !== (active.subject || null));

  // Live preview from the API (sample data + the same validation as save).
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const handle = setTimeout(() => {
      api.admin.notificationTemplates
        .preview(active.key, active.channel, {
          subject: active.channel === 'sms' ? null : subject,
          body,
        })
        .then((p) => {
          if (!cancelled) setPreview(p);
        })
        .catch(() => {
          if (!cancelled) setPreview(null);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [active, subject, body]);

  const groups = useMemo(() => {
    const byKey = new Map<string, NotificationTemplate[]>();
    for (const t of templates) {
      const list = byKey.get(t.key) ?? [];
      list.push(t);
      byKey.set(t.key, list);
    }
    return [...byKey.values()];
  }, [templates]);

  function select(next: string) {
    if (dirty && !window.confirm('Discard unsaved changes?')) return;
    setActiveId(next);
  }

  function insertVariable(name: string) {
    const token = `{{${name}}}`;
    const el = bodyRef.current;
    if (!el) {
      setBody((b) => b + token);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function restoreDefault() {
    if (!active) return;
    setSubject(active.defaultSubject ?? '');
    setBody(active.defaultBody);
  }

  async function save() {
    if (!active) return;
    setSaving(true);
    try {
      const updated = await api.admin.notificationTemplates.update(active.key, active.channel, {
        subject: active.channel === 'sms' ? null : subject,
        body,
      });
      setTemplates((prev) => prev.map((t) => (id(t) === id(updated) ? updated : t)));
      toast.success(`${active.label} (${CHANNEL_LABEL[active.channel]}) saved`);
    } catch (e) {
      toast.error(errorMessage(e, 'Could not save the template'));
    } finally {
      setSaving(false);
    }
  }

  const problems = preview?.problems ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Message templates</h2>
        <p className="mt-1 text-gray-500">
          The text of the SMS, emails and app notifications customers receive. Use the variables
          listed for each message; they are filled in when it is sent. Changes take effect within a
          minute and are recorded in the audit log.
        </p>
      </div>

      <LoadError message={loadError} onRetry={() => void load()} />

      {loading ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
          <Card className="h-fit">
            <CardContent className="max-h-[75vh] space-y-3 overflow-y-auto p-3">
              {groups.map((group) => (
                <div key={group[0].key}>
                  <p className="px-2 text-sm font-medium text-gray-900">{group[0].label}</p>
                  <div className="mt-1 flex flex-wrap gap-1 px-2">
                    {group.map((t) => (
                      <button
                        key={id(t)}
                        type="button"
                        onClick={() => select(id(t))}
                        aria-pressed={activeId === id(t)}
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                          activeId === id(t)
                            ? 'bg-[#2E3192] text-white'
                            : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                        }`}
                      >
                        {CHANNEL_LABEL[t.channel]}
                        {t.customised ? ' •' : ''}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <p className="px-2 pt-2 text-xs text-gray-400">• edited from the built-in text</p>
            </CardContent>
          </Card>

          {active && (
            <div className="grid gap-6 xl:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    {active.label} — {CHANNEL_LABEL[active.channel]}
                  </CardTitle>
                  <CardDescription>{active.description}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {active.channel !== 'sms' && (
                    <div className="space-y-1.5">
                      <Label htmlFor="template-subject">
                        {active.channel === 'email' ? 'Subject' : 'Title'}
                      </Label>
                      <Input
                        id="template-subject"
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        maxLength={200}
                      />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label htmlFor="template-body">
                      {active.channel === 'email' ? 'Body (HTML)' : 'Message'}
                    </Label>
                    <Textarea
                      id="template-body"
                      ref={bodyRef}
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      className={`font-mono text-sm ${active.channel === 'email' ? 'min-h-[280px]' : 'min-h-[140px]'}`}
                    />
                    {active.channel === 'sms' && preview && (
                      <p
                        className={`text-xs ${preview.length > SMS_LIMIT ? 'text-red-600' : 'text-gray-500'}`}
                      >
                        {preview.length} / {SMS_LIMIT} characters with sample data ·{' '}
                        {preview.segments} SMS segment{preview.segments === 1 ? '' : 's'}
                      </p>
                    )}
                  </div>

                  <div>
                    <p className="mb-1.5 text-xs font-medium text-gray-700">
                      Variables (click to insert)
                    </p>
                    {active.variables.length === 0 ? (
                      <p className="text-xs text-gray-500">This message has no variables.</p>
                    ) : (
                      <ul className="space-y-1">
                        {active.variables.map((v) => (
                          <li key={v.name} className="text-xs text-gray-600">
                            <button
                              type="button"
                              onClick={() => insertVariable(v.name)}
                              className="mr-2 rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[#2E3192] hover:bg-blue-100"
                            >
                              {`{{${v.name}}}`}
                            </button>
                            {v.description}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {problems.length > 0 && (
                    <ul
                      role="alert"
                      className="space-y-1 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                    >
                      {problems.map((p, i) => (
                        <li key={i}>{p.message}</li>
                      ))}
                    </ul>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-gray-500">
                      {active.updatedAt && active.updatedBy
                        ? `Last saved ${new Date(active.updatedAt).toLocaleString('en-KE')}`
                        : 'Built-in text'}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={restoreDefault}
                        disabled={
                          body === active.defaultBody &&
                          (subject || null) === (active.defaultSubject || null)
                        }
                      >
                        <RotateCcw className="mr-2 h-4 w-4" />
                        Built-in text
                      </Button>
                      <Button
                        type="button"
                        onClick={() => void save()}
                        disabled={saving || !dirty || problems.length > 0}
                        className="bg-[#2E3192]"
                      >
                        <Save className="mr-2 h-4 w-4" />
                        {saving ? 'Saving…' : 'Save'}
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Preview</CardTitle>
                  <CardDescription>With sample data.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {!preview ? (
                    <Skeleton className="h-32 w-full" />
                  ) : active.channel === 'email' ? (
                    <>
                      <p className="text-sm">
                        <span className="text-gray-500">Subject: </span>
                        <span className="font-medium text-gray-900">{preview.subject}</span>
                      </p>
                      {/* Sandboxed: no scripts, no same-origin access. */}
                      <iframe
                        title="Email preview"
                        sandbox=""
                        srcDoc={preview.body}
                        className="h-80 w-full rounded border border-gray-200 bg-white"
                      />
                    </>
                  ) : active.channel === 'push' ? (
                    <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 shadow-sm">
                      <p className="text-xs text-gray-500">Optex</p>
                      <p className="font-semibold text-gray-900">{preview.subject}</p>
                      <p className="text-sm text-gray-700">{preview.body}</p>
                    </div>
                  ) : (
                    <div className="max-w-sm whitespace-pre-wrap rounded-2xl bg-gray-100 px-4 py-3 text-sm text-gray-900">
                      {preview.body}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
