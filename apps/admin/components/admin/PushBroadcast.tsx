'use client';

/**
 * SPEC-12 E — push broadcast (migration 0105). Sends one app notification to
 * every app user or to the customers of one branch (customers with an order or
 * appointment there). Devices that turned off offers do not receive it. One
 * broadcast per 10 minutes. Permission `notifications.broadcast`.
 */

import { useCallback, useEffect, useState } from 'react';
import { Megaphone, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import type { Branch, PushBroadcast, PushBroadcastAudience } from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Badge } from '../ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { api } from '@/lib/api';
import { LoadError, errorMessage } from '@/lib/feedback';

const MAX_TITLE = 100;
const MAX_BODY = 240;
const LINK_PATTERN = /^\/(?!\/)[A-Za-z0-9\-._~/?=&%]*$/;

const STATUS_STYLE: Record<PushBroadcast['status'], string> = {
  sending: 'bg-amber-100 text-amber-800',
  sent: 'bg-green-100 text-green-800',
  failed: 'bg-red-100 text-red-700',
};

export function PushBroadcastPage() {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [link, setLink] = useState('');
  const [audience, setAudience] = useState<PushBroadcastAudience>('all');
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [history, setHistory] = useState<PushBroadcast[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoadError(null);
    try {
      setHistory(await api.admin.pushBroadcasts.list());
    } catch (e) {
      setLoadError(errorMessage(e, 'Could not load recent broadcasts'));
    }
  }, []);

  useEffect(() => {
    void loadHistory();
    api.branches
      .list()
      .then(setBranches)
      .catch(() => setBranches([]));
  }, [loadHistory]);

  // A send finishes after the request returns; refresh while one is running.
  useEffect(() => {
    if (!history.some((b) => b.status === 'sending')) return;
    const handle = setTimeout(() => void loadHistory(), 3000);
    return () => clearTimeout(handle);
  }, [history, loadHistory]);

  const linkValid = !link.trim() || LINK_PATTERN.test(link.trim());
  const canSend =
    title.trim().length > 0 &&
    body.trim().length > 0 &&
    linkValid &&
    (audience === 'all' || !!branchId) &&
    !sending;

  async function send() {
    const audienceText =
      audience === 'all'
        ? 'every app user'
        : `customers of ${branches.find((b) => b.id === branchId)?.name ?? 'the branch'}`;
    if (!window.confirm(`Send this notification to ${audienceText} now? It cannot be recalled.`)) {
      return;
    }
    setSending(true);
    try {
      const sent = await api.admin.pushBroadcasts.send({
        title: title.trim(),
        body: body.trim(),
        link: link.trim() || null,
        audience,
        branchId: audience === 'branch' ? branchId : null,
      });
      setHistory((prev) => [sent, ...prev.filter((b) => b.id !== sent.id)]);
      setTitle('');
      setBody('');
      setLink('');
      toast.success('Broadcast is being sent');
    } catch (e) {
      toast.error(errorMessage(e, 'Could not send the broadcast'));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Push broadcast</h2>
        <p className="mt-1 text-gray-500">
          Send an app notification to all app users or to the customers of one branch. Customers who
          turned off offer notifications will not receive it. You can send one broadcast every 10
          minutes.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">New broadcast</CardTitle>
            <CardDescription>Sent immediately. It cannot be recalled.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="broadcast-title">Title</Label>
              <Input
                id="broadcast-title"
                value={title}
                maxLength={MAX_TITLE}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Weekend sale"
              />
              <p className="text-xs text-gray-500">
                {title.length} / {MAX_TITLE}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="broadcast-body">Message</Label>
              <Textarea
                id="broadcast-body"
                value={body}
                maxLength={MAX_BODY}
                onChange={(e) => setBody(e.target.value)}
                className="min-h-[100px]"
                placeholder="20% off all sunglasses until Sunday."
              />
              <p className="text-xs text-gray-500">
                {body.length} / {MAX_BODY}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="broadcast-link">Opens (optional)</Label>
              <Input
                id="broadcast-link"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="/offers or /products/<slug>"
                aria-invalid={!linkValid}
              />
              {!linkValid && (
                <p className="text-xs text-red-600">
                  Use an in-app path starting with /, for example /offers or
                  /products/classic-aviator.
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Audience</Label>
              <div className="flex gap-2" role="radiogroup" aria-label="Audience">
                {(['all', 'branch'] as const).map((a) => (
                  <button
                    key={a}
                    type="button"
                    role="radio"
                    aria-checked={audience === a}
                    onClick={() => setAudience(a)}
                    className={`rounded-full px-3 py-1.5 text-sm font-medium ${
                      audience === a ? 'bg-[#2E3192] text-white' : 'bg-gray-100 text-gray-700'
                    }`}
                  >
                    {a === 'all' ? 'All app users' : 'Customers of a branch'}
                  </button>
                ))}
              </div>
              {audience === 'branch' && (
                <Select value={branchId} onValueChange={setBranchId}>
                  <SelectTrigger aria-label="Branch" className="mt-2">
                    <SelectValue placeholder="Choose a branch" />
                  </SelectTrigger>
                  <SelectContent>
                    {branches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {(title || body) && (
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 shadow-sm">
                <p className="text-xs text-gray-500">Optex · preview</p>
                <p className="font-semibold text-gray-900">{title}</p>
                <p className="text-sm text-gray-700">{body}</p>
              </div>
            )}

            <div className="flex justify-end">
              <Button
                type="button"
                onClick={() => void send()}
                disabled={!canSend}
                className="bg-[#2E3192]"
              >
                <Megaphone className="mr-2 h-4 w-4" />
                {sending ? 'Sending…' : 'Send now'}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Recent broadcasts</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => void loadHistory()}>
              <RefreshCw className="h-4 w-4" />
              <span className="sr-only">Refresh</span>
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <LoadError message={loadError} onRetry={() => void loadHistory()} />
            {history.length === 0 && !loadError && (
              <p className="text-sm text-gray-500">No broadcasts yet.</p>
            )}
            {history.map((b) => (
              <div key={b.id} className="rounded-lg border border-gray-200 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-gray-900">{b.title}</p>
                    <p className="text-sm text-gray-600">{b.body}</p>
                  </div>
                  <Badge className={STATUS_STYLE[b.status]}>{b.status}</Badge>
                </div>
                <p className="mt-2 text-xs text-gray-500">
                  {new Date(b.createdAt).toLocaleString('en-KE')} ·{' '}
                  {b.audience === 'all' ? 'All app users' : (b.branchName ?? 'Branch')}
                  {b.link ? ` · opens ${b.link}` : ''}
                  {b.status !== 'sending' &&
                    ` · reached ${b.devicesDelivered} of ${b.devicesAttempted} device${
                      b.devicesAttempted === 1 ? '' : 's'
                    }`}
                </p>
                {b.error && <p className="mt-1 text-xs text-red-600">{b.error}</p>}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
