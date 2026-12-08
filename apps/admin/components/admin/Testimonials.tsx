'use client';

/**
 * Storefront testimonials (SPEC-12 D, migration 0102). Staff with
 * `content.write` add, edit, hide and delete the quotes the home page shows.
 * The section is hidden on the storefront while no testimonial is active.
 * Only publish real customers' words, with their permission. Every change is
 * recorded in the audit log.
 */

import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Star, Trash2 } from 'lucide-react';
import type { AdminTestimonial, CreateTestimonialInput } from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Badge } from '../ui/badge';
import { Skeleton } from '../ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { api } from '@/lib/api';
import { LoadError, errorMessage, toastError } from '@/lib/feedback';
import { toast } from 'sonner';

interface Draft {
  name: string;
  location: string;
  quote: string;
  rating: number;
  photoUrl: string;
  active: boolean;
  sortOrder: string;
}

const EMPTY: Draft = {
  name: '',
  location: '',
  quote: '',
  rating: 5,
  photoUrl: '',
  active: true,
  sortOrder: '0',
};

function toDraft(t: AdminTestimonial): Draft {
  return {
    name: t.name,
    location: t.location ?? '',
    quote: t.quote,
    rating: t.rating,
    photoUrl: t.photoUrl ?? '',
    active: t.active,
    sortOrder: String(t.sortOrder),
  };
}

function toInput(d: Draft): CreateTestimonialInput {
  return {
    name: d.name.trim(),
    location: d.location.trim() || null,
    quote: d.quote.trim(),
    rating: d.rating,
    photoUrl: d.photoUrl.trim() || null,
    active: d.active,
    sortOrder: Number.parseInt(d.sortOrder, 10) || 0,
  };
}

export function Testimonials() {
  const [rows, setRows] = useState<AdminTestimonial[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** null = closed; 'new' = adding; otherwise the row being edited. */
  const [editing, setEditing] = useState<AdminTestimonial | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setRows(await api.admin.testimonials.list());
    } catch (e) {
      setLoadError(errorMessage(e, 'Could not load testimonials'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openNew() {
    setDraft(EMPTY);
    setEditing('new');
  }

  function openEdit(row: AdminTestimonial) {
    setDraft(toDraft(row));
    setEditing(row);
  }

  async function save() {
    if (!draft.name.trim() || !draft.quote.trim()) {
      toast.error('Name and quote are required');
      return;
    }
    setSaving(true);
    try {
      if (editing === 'new') {
        await api.admin.testimonials.create(toInput(draft));
        toast.success('Testimonial added');
      } else if (editing) {
        await api.admin.testimonials.update(editing.id, toInput(draft));
        toast.success('Testimonial saved');
      }
      setEditing(null);
      await load();
    } catch (e) {
      toastError(e, 'Could not save');
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(row: AdminTestimonial) {
    setBusyId(row.id);
    try {
      const updated = await api.admin.testimonials.update(row.id, { active: !row.active });
      setRows((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (e) {
      toastError(e, 'Could not update');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(row: AdminTestimonial) {
    if (!window.confirm(`Delete the testimonial from ${row.name}? This cannot be undone.`)) return;
    setBusyId(row.id);
    try {
      await api.admin.testimonials.remove(row.id);
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      toast.success('Testimonial deleted');
    } catch (e) {
      toastError(e, 'Could not delete');
    } finally {
      setBusyId(null);
    }
  }

  const activeCount = rows.filter((r) => r.active).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Testimonials</h2>
          <p className="mt-1 max-w-2xl text-gray-500">
            Customer quotes on the storefront home page. Only publish real customers&rsquo; words,
            with their permission. The section is hidden while none is active. Changes appear on the
            storefront within a few minutes.
          </p>
        </div>
        <Button onClick={openNew} className="bg-[#2E3192]">
          <Plus className="mr-2 h-4 w-4" />
          Add testimonial
        </Button>
      </div>

      <LoadError message={loadError} onRetry={() => void load()} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">All testimonials</CardTitle>
          <CardDescription>
            {activeCount === 0
              ? 'None active: the home page does not show the section.'
              : `${activeCount} active, shown in order (lowest order number first).`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-40 w-full" />
          ) : rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400">No testimonials yet.</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {rows.map((row) => (
                <li key={row.id} className="flex flex-wrap items-start gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-gray-900">{row.name}</span>
                      {row.location && (
                        <span className="text-sm text-gray-500">· {row.location}</span>
                      )}
                      <span
                        className="flex items-center gap-0.5 text-amber-500"
                        aria-label={`${row.rating} out of 5`}
                      >
                        {Array.from({ length: row.rating }, (_, i) => (
                          <Star key={i} className="h-3.5 w-3.5 fill-current" />
                        ))}
                      </span>
                      {row.active ? (
                        <Badge className="bg-green-100 text-green-800 hover:bg-green-100">
                          Active
                        </Badge>
                      ) : (
                        <Badge variant="secondary">Hidden</Badge>
                      )}
                      <span className="text-xs text-gray-400">Order {row.sortOrder}</span>
                    </div>
                    <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-gray-700">
                      {row.quote}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void toggleActive(row)}
                      disabled={busyId === row.id}
                    >
                      {row.active ? 'Hide' : 'Show'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openEdit(row)}
                      aria-label={`Edit testimonial from ${row.name}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void remove(row)}
                      disabled={busyId === row.id}
                      aria-label={`Delete testimonial from ${row.name}`}
                      className="text-red-600 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && !saving && setEditing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? 'Add testimonial' : 'Edit testimonial'}</DialogTitle>
            <DialogDescription>
              Shown on the home page exactly as written. Use the customer&rsquo;s first name and
              area unless they agreed to more.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="t-name">Name</Label>
                <Input
                  id="t-name"
                  value={draft.name}
                  maxLength={80}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="t-location">Location (optional)</Label>
                <Input
                  id="t-location"
                  value={draft.location}
                  maxLength={80}
                  placeholder="e.g. Westlands, Nairobi"
                  onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="t-quote">Quote</Label>
              <Textarea
                id="t-quote"
                value={draft.quote}
                maxLength={600}
                className="min-h-[120px]"
                onChange={(e) => setDraft({ ...draft, quote: e.target.value })}
              />
              <p className="text-xs text-gray-400">{draft.quote.length}/600</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="t-rating">Rating</Label>
                <select
                  id="t-rating"
                  value={draft.rating}
                  onChange={(e) => setDraft({ ...draft, rating: Number(e.target.value) })}
                  className="h-9 w-full rounded-md border border-gray-200 bg-white px-3 text-sm"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} star{n === 1 ? '' : 's'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="t-order">Order</Label>
                <Input
                  id="t-order"
                  type="number"
                  value={draft.sortOrder}
                  onChange={(e) => setDraft({ ...draft, sortOrder: e.target.value })}
                />
              </div>
              <div className="flex items-end gap-2 pb-2">
                <input
                  id="t-active"
                  type="checkbox"
                  checked={draft.active}
                  onChange={(e) => setDraft({ ...draft, active: e.target.checked })}
                  className="h-4 w-4"
                />
                <Label htmlFor="t-active">Active</Label>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="t-photo">Photo URL (optional)</Label>
              <Input
                id="t-photo"
                value={draft.photoUrl}
                maxLength={500}
                placeholder="https://… or /testimonials/name.webp"
                onChange={(e) => setDraft({ ...draft, photoUrl: e.target.value })}
              />
              <p className="text-xs text-gray-400">Without a photo the initials are shown.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={() => void save()} disabled={saving} className="bg-[#2E3192]">
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
