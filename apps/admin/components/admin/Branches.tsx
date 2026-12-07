'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { MapPin, Phone, Clock, Edit, Check, Users, Plus, Power } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Skeleton } from '../ui/skeleton';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { isShortMapsLink, parseMapsCoordinates } from '@optex/validators';
import { api } from '../../lib/api';
import { useCurrentUser } from '@/lib/user-context';
import { LoadError, errorMessage, toastError } from '@/lib/feedback';

interface Branch {
  id: string;
  name: string;
  address: string;
  /** Town or city (migration 0076). */
  town: string;
  /** https map share link, used for directions when there are no coordinates. */
  mapsUrl: string;
  phone: string;
  hoursWeekday: string;
  hoursSaturday: string;
  hoursSunday: string;
  /**
   * Read-only per-day summary of the stored hours, e.g. `Mon–Thu 09:00 - 18:00`.
   * After creation, hours (and breaks) are edited on the appointment slot
   * settings page, which keeps the per-weekday structure; this page used to
   * write Mon–Fri back as one range, overwriting per-day hours set there.
   */
  hoursSummary?: string[];
  lat: string;
  lng: string;
  mapEmbedUrl: string;
  /** Max concurrent non-cancelled bookings per slot at this branch (SPEC-04 R6). */
  capacity: number;
  isActive: boolean;
  /** Only used when creating — the URL key, e.g. `westlands`. */
  slug?: string;
}

const EMPTY_BRANCH: Branch = {
  id: '',
  name: '',
  address: '',
  town: '',
  mapsUrl: '',
  phone: '',
  hoursWeekday: '09:00 - 18:00',
  hoursSaturday: '09:00 - 16:00',
  hoursSunday: 'Closed',
  lat: '',
  lng: '',
  mapEmbedUrl: '',
  capacity: 1,
  isActive: true,
  slug: '',
};

function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

/** The `hours` jsonb from the three text fields (Mon–Fri share one range). */
function buildHours(b: Branch): Record<string, [string, string] | null> {
  const weekday = textToRange(b.hoursWeekday);
  const hours: Record<string, [string, string] | null> = {
    sat: textToRange(b.hoursSaturday),
    sun: textToRange(b.hoursSunday),
  };
  for (const day of WEEKDAY_KEYS) hours[day] = weekday;
  return hours;
}

/** Weekday keys of `branches.hours`, in the order the slot engine expects. */
const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri'] as const;

const DAY_LABELS: Record<string, string> = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

/** Groups consecutive days with the same range: `["Mon–Fri: 09:00 - 18:00", ...]`. */
function summarizeHours(hours: Record<string, unknown>): string[] {
  const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const out: string[] = [];
  let start = 0;
  for (let i = 1; i <= days.length; i++) {
    const prev = rangeToText(hours[days[i - 1]]);
    if (i < days.length && rangeToText(hours[days[i]]) === prev) continue;
    const label =
      start === i - 1
        ? DAY_LABELS[days[start]]
        : `${DAY_LABELS[days[start]]}–${DAY_LABELS[days[i - 1]]}`;
    out.push(`${label}: ${prev}`);
    start = i;
  }
  return out;
}

/** Accepts `["09:00","18:00"]` and renders it as `09:00 - 18:00`. */
function rangeToText(range: unknown): string {
  if (!Array.isArray(range) || range.length < 2) return 'Closed';
  return `${range[0]} - ${range[1]}`;
}

/**
 * Parse `09:00 - 18:00` back into `["09:00","18:00"]`. Anything that is not a
 * valid 24h range — including the literal "Closed" — becomes `null`, which is
 * how the schema represents a closed day.
 */
function textToRange(text: string): [string, string] | null {
  const match = text.trim().match(/^([01]\d|2[0-3]):([0-5]\d)\s*[-–]\s*([01]\d|2[0-3]):([0-5]\d)$/);
  if (!match) return null;
  return [`${match[1]}:${match[2]}`, `${match[3]}:${match[4]}`];
}

function mapDbRowToBranch(branch: Record<string, unknown>): Branch {
  // `branches.hours` is keyed by short weekday with `[open, close]` arrays —
  // `{ mon: ["09:00","18:00"], sun: null }`. This component previously read
  // `hours.weekday` / `.saturday` / `.sunday`, which never exist in real data,
  // so it displayed placeholders and then wrote that invented shape back,
  // destroying the per-weekday structure the appointment slot engine reads.
  const hours = (branch.hours ?? {}) as Record<string, unknown>;
  const hoursWeekday = rangeToText(hours.mon);
  const hoursSaturday = rangeToText(hours.sat);
  const hoursSunday = rangeToText(hours.sun);

  const lat = String(branch.lat ?? '');
  const lng = String(branch.lng ?? '');
  const mapEmbedUrl =
    branch.lat && branch.lng
      ? `https://maps.google.com/maps?q=${branch.lat},${branch.lng}&output=embed`
      : '';

  return {
    id: branch.id as string,
    name: (branch.name as string) ?? '',
    address: (branch.address as string) ?? '',
    town: (branch.town as string) ?? '',
    mapsUrl: (branch.maps_url as string) ?? '',
    phone: (branch.phone as string) ?? '',
    hoursWeekday,
    hoursSaturday,
    hoursSunday,
    hoursSummary: summarizeHours(hours),
    lat,
    lng,
    mapEmbedUrl,
    capacity: Number(branch.capacity) || 1,
    isActive: branch.is_active !== false,
  };
}

function EditBranchDialog({
  branch,
  open,
  onOpenChange,
  onSave,
  mode = 'edit',
}: {
  branch: Branch;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSave: (updated: Branch) => void;
  mode?: 'edit' | 'create';
}) {
  const [draft, setDraft] = useState({ ...branch });
  const [mapsHint, setMapsHint] = useState<{ text: string; tone: 'info' | 'warn' }>({
    text: 'Paste a full Google Maps link: the coordinates are filled in from it. Used for directions.',
    tone: 'info',
  });
  const creating = mode === 'create';
  const mapsUrlValid = draft.mapsUrl.trim() === '' || /^https:\/\/\S+$/.test(draft.mapsUrl.trim());
  const canSave =
    draft.name.trim() !== '' && (!creating || (draft.slug ?? '').trim() !== '') && mapsUrlValid;

  /** Stores the link and, when it carries coordinates, fills lat/lng from it. */
  function onMapsLinkChange(value: string) {
    const coords = parseMapsCoordinates(value);
    setDraft((d) => ({
      ...d,
      mapsUrl: value,
      ...(coords ? { lat: String(coords.lat), lng: String(coords.lng) } : {}),
    }));
    if (!value.trim()) {
      setMapsHint({ text: 'Optional. Paste a full Google Maps link.', tone: 'info' });
    } else if (coords) {
      setMapsHint({
        text: `Coordinates filled in from the link: ${coords.lat}, ${coords.lng}.`,
        tone: 'info',
      });
    } else if (isShortMapsLink(value)) {
      setMapsHint({
        text: 'Short links do not contain coordinates. Open the link, then copy the full address from the browser bar, or type latitude and longitude below.',
        tone: 'warn',
      });
    } else if (!/^https:\/\//i.test(value.trim())) {
      setMapsHint({ text: 'The link must start with https://', tone: 'warn' });
    } else {
      setMapsHint({
        text: 'No coordinates found in this link. Type latitude and longitude below.',
        tone: 'warn',
      });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{creating ? 'New Branch' : `Edit Branch — ${branch.name}`}</DialogTitle>
          <DialogDescription>
            {creating
              ? 'Add a store location. Hours look like "09:00 - 18:00", or "Closed".'
              : 'Update address, phone and coordinates'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="branch-name">Branch Name</Label>
            <Input
              id="branch-name"
              value={draft.name}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  name: e.target.value,
                  // Suggest a slug from the name until the user edits it.
                  ...(creating && (d.slug === '' || d.slug === slugify(d.name))
                    ? { slug: slugify(e.target.value) }
                    : {}),
                }))
              }
            />
          </div>
          {creating && (
            <div className="space-y-1.5">
              <Label htmlFor="branch-slug">Slug</Label>
              <Input
                id="branch-slug"
                value={draft.slug ?? ''}
                onChange={(e) => setDraft((d) => ({ ...d, slug: slugify(e.target.value) }))}
                placeholder="e.g. westlands"
              />
              <p className="text-xs text-gray-500">Used in links. Cannot be changed later here.</p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Address</Label>
            <Input
              value={draft.address}
              onChange={(e) => setDraft((d) => ({ ...d, address: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="branch-town">Town</Label>
            <Input
              id="branch-town"
              value={draft.town}
              onChange={(e) => setDraft((d) => ({ ...d, town: e.target.value }))}
              placeholder="e.g. Nairobi"
              maxLength={80}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Phone</Label>
            <Input
              value={draft.phone}
              onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
            />
          </div>
          {!creating && (
            <div className="space-y-1.5">
              <Label>Opening Hours</Label>
              <div className="text-sm text-gray-600">
                {(branch.hoursSummary ?? []).map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
              <p className="text-xs text-gray-500">
                Per-day hours and breaks are set in{' '}
                <Link href="/appointments/settings" className="text-brand-blue underline">
                  Appointment slot settings
                </Link>
                .
              </p>
            </div>
          )}
          {creating && (
            <div className="space-y-2">
              <Label>Opening Hours</Label>
              <div className="grid gap-2">
                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="col-span-1 text-sm text-gray-500">Mon – Fri</span>
                  <Input
                    className="col-span-2"
                    value={draft.hoursWeekday}
                    onChange={(e) => setDraft((d) => ({ ...d, hoursWeekday: e.target.value }))}
                  />
                </div>
                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="col-span-1 text-sm text-gray-500">Saturday</span>
                  <Input
                    className="col-span-2"
                    value={draft.hoursSaturday}
                    onChange={(e) => setDraft((d) => ({ ...d, hoursSaturday: e.target.value }))}
                  />
                </div>
                <div className="grid grid-cols-3 items-center gap-2">
                  <span className="col-span-1 text-sm text-gray-500">Sunday</span>
                  <Input
                    className="col-span-2"
                    value={draft.hoursSunday}
                    onChange={(e) => setDraft((d) => ({ ...d, hoursSunday: e.target.value }))}
                  />
                </div>
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="branch-maps-url">Google Maps link</Label>
            <Input
              id="branch-maps-url"
              value={draft.mapsUrl}
              onChange={(e) => onMapsLinkChange(e.target.value)}
              placeholder="https://www.google.com/maps/place/..."
              maxLength={500}
            />
            <p
              className={`text-xs ${mapsHint.tone === 'warn' ? 'text-amber-700' : 'text-gray-500'}`}
              aria-live="polite"
            >
              {mapsHint.text}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Latitude</Label>
              <Input
                value={draft.lat}
                onChange={(e) => setDraft((d) => ({ ...d, lat: e.target.value }))}
                placeholder="-1.2833"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Longitude</Label>
              <Input
                value={draft.lng}
                onChange={(e) => setDraft((d) => ({ ...d, lng: e.target.value }))}
                placeholder="36.8172"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Slot Capacity</Label>
            <Input
              type="number"
              min={1}
              step={1}
              value={draft.capacity}
              onChange={(e) =>
                setDraft((d) => ({ ...d, capacity: Math.max(1, Number(e.target.value) || 1) }))
              }
            />
            <p className="text-xs text-gray-500">
              Max appointments this branch can take at the same time slot.
            </p>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              disabled={!canSave}
              onClick={() => {
                onSave(draft);
                onOpenChange(false);
              }}
              className="bg-[#141776] hover:bg-[#0f1258]"
            >
              <Check className="mr-2 h-4 w-4" />
              {creating ? 'Create Branch' : 'Save Changes'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function BranchCardSkeleton() {
  return (
    <Card className="overflow-hidden">
      <Skeleton className="h-48 rounded-none" />
      <CardContent className="space-y-4 p-5">
        <div className="flex items-start justify-between">
          <div className="space-y-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-16" />
          </div>
          <Skeleton className="h-8 w-16" />
        </div>
        <div className="space-y-2.5">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-3 w-full" />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function Branches() {
  const { hasPermission } = useCurrentUser();
  const canWrite = hasPermission('branches.write');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [editTarget, setEditTarget] = useState<Branch | null>(null);
  const [creating, setCreating] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<Branch | null>(null);
  const [toggling, setToggling] = useState(false);
  /** Validation message from the API when a branch update is rejected. */
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    setLoading(true);
    setLoadError(null);
    // `/branches/admin/all` includes inactive branches; the public list does not.
    api.admin.branches
      .listAll()
      .then((rows) =>
        setBranches(rows.map((r) => mapDbRowToBranch(r as unknown as Record<string, unknown>))),
      )
      .catch((e) => setLoadError(errorMessage(e, 'Could not load branches')))
      .finally(() => setLoading(false));
  }, [reloadKey]);

  function createBranch(draft: Branch) {
    void (async () => {
      try {
        const lat = parseFloat(draft.lat);
        const lng = parseFloat(draft.lng);
        const created = await api.admin.branches.create({
          slug: (draft.slug ?? '').trim() || slugify(draft.name),
          name: draft.name.trim(),
          ...(draft.address.trim() ? { address: draft.address.trim() } : {}),
          ...(draft.town.trim() ? { town: draft.town.trim() } : {}),
          ...(draft.mapsUrl.trim() ? { maps_url: draft.mapsUrl.trim() } : {}),
          ...(draft.phone.trim() ? { phone: draft.phone.trim() } : {}),
          ...(Number.isFinite(lat) ? { lat } : {}),
          ...(Number.isFinite(lng) ? { lng } : {}),
          hours: buildHours(draft),
          capacity: draft.capacity,
          is_active: true,
        });
        setBranches((prev) => [
          ...prev,
          mapDbRowToBranch(created as unknown as Record<string, unknown>),
        ]);
        setSaveError('');
        toast.success(`Branch ${created.name} created`);
      } catch (e) {
        setSaveError(errorMessage(e, 'Could not create the branch.'));
      }
    })();
  }

  /**
   * Deactivate / reactivate via PATCH `is_active`. Deliberately NOT the
   * `DELETE /branches/:id` route: that is a hard delete of a row that orders,
   * inventory, appointments and staff all reference, so it would either fail
   * on a foreign key or take history with it. Inactive branches drop out of
   * the storefront and booking (the public list filters `is_active`).
   */
  async function confirmToggle() {
    if (!toggleTarget) return;
    const target = toggleTarget;
    setToggling(true);
    try {
      await api.admin.branches.update(target.id, { is_active: !target.isActive });
      setBranches((prev) =>
        prev.map((b) => (b.id === target.id ? { ...b, isActive: !target.isActive } : b)),
      );
      toast.success(`${target.name} ${target.isActive ? 'deactivated' : 'reactivated'}`);
      setToggleTarget(null);
    } catch (e) {
      toastError(e, 'Could not change the branch status');
    } finally {
      setToggling(false);
    }
  }

  function saveBranch(updated: Branch) {
    const previous = branches;
    // Optimistically update local state, then roll back if the API rejects.
    const embed =
      updated.lat && updated.lng
        ? `https://maps.google.com/maps?q=${updated.lat},${updated.lng}&output=embed`
        : '';
    setBranches((prev) =>
      prev.map((b) => (b.id === updated.id ? { ...updated, mapEmbedUrl: embed } : b)),
    );

    void (async () => {
      try {
        const lat = parseFloat(updated.lat);
        const lng = parseFloat(updated.lng);
        await api.admin.branches.update(updated.id, {
          name: updated.name,
          address: updated.address,
          town: updated.town.trim() || null,
          maps_url: updated.mapsUrl.trim() || null,
          phone: updated.phone,
          ...(Number.isFinite(lat) ? { lat } : {}),
          ...(Number.isFinite(lng) ? { lng } : {}),
          // `hours` deliberately not sent: it is owned by the appointment slot
          // settings page after creation (per-day hours + breaks).
          capacity: updated.capacity,
        });
        setSaveError('');
      } catch (e) {
        setBranches(previous);
        setSaveError((e as Error)?.message ?? 'Could not save the branch.');
      }
    })();
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Branch Management</h2>
          <p className="mt-1 text-gray-500">
            Manage store locations, hours, and contact information
          </p>
        </div>
        {canWrite && (
          <Button onClick={() => setCreating(true)} className="bg-[#141776] hover:bg-[#0f1258]">
            <Plus className="mr-2 h-4 w-4" />
            New Branch
          </Button>
        )}
      </div>

      <LoadError message={loadError} onRetry={() => setReloadKey((k) => k + 1)} />

      {saveError && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{saveError}</p>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {loading
          ? Array.from({ length: 3 }).map((_, i) => <BranchCardSkeleton key={i} />)
          : branches.map((branch) => (
              <Card key={branch.id} className="overflow-hidden">
                <div className="relative h-48 bg-gray-100">
                  {branch.mapEmbedUrl ? (
                    <iframe
                      src={branch.mapEmbedUrl}
                      className="h-full w-full border-0"
                      allowFullScreen={false}
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                      title={`Map for ${branch.name}`}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-sm text-gray-400">
                      No map coordinates
                    </div>
                  )}
                </div>
                <CardContent className="space-y-4 p-5">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-bold text-gray-900">{branch.name}</h3>
                      {branch.isActive ? (
                        <span className="mt-1 inline-block rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">
                          Active
                        </span>
                      ) : (
                        <span className="mt-1 inline-block rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                          Inactive
                        </span>
                      )}
                    </div>
                    {canWrite && (
                      <div className="flex gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setEditTarget(branch)}
                          className="h-8 px-3"
                        >
                          <Edit className="mr-1.5 h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setToggleTarget(branch)}
                          className={`h-8 px-2 ${branch.isActive ? 'text-red-600 hover:text-red-700' : 'text-green-700'}`}
                          title={branch.isActive ? 'Deactivate branch' : 'Reactivate branch'}
                          aria-label={`${branch.isActive ? 'Deactivate' : 'Reactivate'} ${branch.name}`}
                        >
                          <Power className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5 text-sm">
                    <div className="flex items-start gap-2.5 text-gray-600">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#141776]" />
                      <span>
                        {branch.address}
                        {branch.town ? `, ${branch.town}` : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 text-gray-600">
                      <Phone className="h-4 w-4 shrink-0 text-[#141776]" />
                      <span>{branch.phone}</span>
                    </div>
                    <div className="flex items-start gap-2.5 text-gray-600">
                      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#141776]" />
                      <div>
                        {(branch.hoursSummary ?? []).map((line) => (
                          <p key={line}>{line}</p>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 text-gray-600">
                      <Users className="h-4 w-4 shrink-0 text-[#141776]" />
                      <span>
                        Slot capacity: {branch.capacity} concurrent{' '}
                        {branch.capacity === 1 ? 'booking' : 'bookings'}
                      </span>
                    </div>
                  </div>

                  <div className="flex gap-2 border-t pt-2 text-xs text-gray-400">
                    <span>Lat: {branch.lat}</span>
                    <span>·</span>
                    <span>Lng: {branch.lng}</span>
                    {!branch.lat && !branch.lng && (
                      <span className="text-amber-600">· needs coordinates</span>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
      </div>

      {!loading && !loadError && branches.length === 0 && (
        <p className="py-8 text-center text-sm text-gray-400">No branches yet.</p>
      )}

      {editTarget && (
        <EditBranchDialog
          branch={editTarget}
          open={!!editTarget}
          onOpenChange={(v) => !v && setEditTarget(null)}
          onSave={saveBranch}
        />
      )}

      {creating && (
        <EditBranchDialog
          mode="create"
          branch={EMPTY_BRANCH}
          open={creating}
          onOpenChange={(v) => !v && setCreating(false)}
          onSave={createBranch}
        />
      )}

      <AlertDialog open={!!toggleTarget} onOpenChange={(v) => !v && setToggleTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {toggleTarget?.isActive ? 'Deactivate' : 'Reactivate'} {toggleTarget?.name}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {toggleTarget?.isActive
                ? 'The branch disappears from the storefront branch list and can no longer take new appointments. Its orders, stock and history are kept, and you can reactivate it at any time.'
                : 'The branch shows on the storefront again and can take appointments.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={toggling}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={toggling}
              onClick={(e) => {
                e.preventDefault();
                void confirmToggle();
              }}
              className={toggleTarget?.isActive ? 'bg-red-600 hover:bg-red-700' : ''}
            >
              {toggleTarget?.isActive ? 'Deactivate' : 'Reactivate'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
