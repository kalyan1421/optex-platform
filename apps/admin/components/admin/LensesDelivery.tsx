'use client';
import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Glasses, Plus, Save, Trash2, Truck } from 'lucide-react';
import { toast } from 'sonner';
import type { DeliverySettings, LensOption, LensOptionKind } from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { Skeleton } from '../ui/skeleton';
import { api } from '../../lib/api';
import { LoadError, errorMessage, toastError } from '@/lib/feedback';

/**
 * Settings → Lenses & delivery (migration 0058, permission `settings.write`).
 *
 * Edits the lens configurator's options (price, name, description, whether a
 * prescription is required, active, display order) and the delivery settings
 * (flat fee, free-delivery threshold, store pickup, Nairobi same-day). Every
 * save is audit-logged by the API. Prices are whole KES; `place_order`
 * re-prices every order from these rows, so a change applies to the next
 * checkout — orders already placed keep their frozen snapshot.
 */

type Draft = Pick<
  LensOption,
  'name' | 'description' | 'priceKes' | 'requiresPrescription' | 'active' | 'sort'
>;

const EMPTY_NEW = {
  code: '',
  kind: 'coating' as LensOptionKind,
  name: '',
  description: '',
  priceKes: 0,
  requiresPrescription: false,
};

function draftOf(o: LensOption): Draft {
  return {
    name: o.name,
    description: o.description,
    priceKes: o.priceKes,
    requiresPrescription: o.requiresPrescription,
    active: o.active,
    sort: o.sort,
  };
}

function isDirty(o: LensOption, d: Draft | undefined): boolean {
  if (!d) return false;
  return (
    d.name !== o.name ||
    (d.description ?? '') !== (o.description ?? '') ||
    d.priceKes !== o.priceKes ||
    d.requiresPrescription !== o.requiresPrescription ||
    d.active !== o.active ||
    d.sort !== o.sort
  );
}

function OptionTable({
  kind,
  options,
  drafts,
  setDraft,
  onSave,
  onMove,
  onDelete,
  savingId,
}: {
  kind: LensOptionKind;
  options: LensOption[];
  drafts: Record<string, Draft>;
  setDraft: (id: string, patch: Partial<Draft>) => void;
  onSave: (o: LensOption) => void;
  onMove: (o: LensOption, dir: -1 | 1) => void;
  onDelete: (o: LensOption) => void;
  savingId: string | null;
}) {
  const rows = options.filter((o) => o.kind === kind);
  if (rows.length === 0) {
    return <p className="text-sm text-gray-400">No options yet.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs uppercase tracking-wide text-gray-500">
            <th className="py-2 pr-2">Order</th>
            <th className="py-2 pr-2">Name &amp; description</th>
            <th className="py-2 pr-2">Price (KES)</th>
            {kind === 'vision' && <th className="py-2 pr-2">Needs prescription</th>}
            <th className="py-2 pr-2">Active</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((o, i) => {
            const d = drafts[o.id] ?? draftOf(o);
            const dirty = isDirty(o, drafts[o.id]);
            return (
              <tr key={o.id} className="border-b align-top last:border-0">
                <td className="py-3 pr-2">
                  <div className="flex flex-col gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Move ${o.name} up`}
                      disabled={i === 0 || savingId !== null}
                      onClick={() => onMove(o, -1)}
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Move ${o.name} down`}
                      disabled={i === rows.length - 1 || savingId !== null}
                      onClick={() => onMove(o, 1)}
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </td>
                <td className="min-w-[260px] py-3 pr-2">
                  <Input
                    aria-label={`${o.code} name`}
                    value={d.name}
                    maxLength={80}
                    onChange={(e) => setDraft(o.id, { name: e.target.value })}
                  />
                  <textarea
                    aria-label={`${o.code} description`}
                    value={d.description ?? ''}
                    maxLength={500}
                    rows={2}
                    onChange={(e) => setDraft(o.id, { description: e.target.value })}
                    className="mt-1 w-full rounded-md border px-3 py-1.5 text-xs text-gray-600"
                  />
                  <p className="mt-0.5 font-mono text-[11px] text-gray-400">{o.code}</p>
                </td>
                <td className="py-3 pr-2">
                  <Input
                    aria-label={`${o.code} price`}
                    type="number"
                    min={0}
                    step={50}
                    className="w-28"
                    value={d.priceKes}
                    onChange={(e) =>
                      setDraft(o.id, { priceKes: Math.max(0, Math.round(Number(e.target.value))) })
                    }
                  />
                </td>
                {kind === 'vision' && (
                  <td className="py-3 pr-2">
                    <Switch
                      aria-label={`${o.code} needs prescription`}
                      checked={d.requiresPrescription}
                      onCheckedChange={(v) => setDraft(o.id, { requiresPrescription: v })}
                    />
                  </td>
                )}
                <td className="py-3 pr-2">
                  <Switch
                    aria-label={`${o.code} active`}
                    checked={d.active}
                    onCheckedChange={(v) => setDraft(o.id, { active: v })}
                  />
                </td>
                <td className="py-3">
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      disabled={!dirty || savingId !== null}
                      onClick={() => onSave(o)}
                      className="bg-[#2E3192] hover:bg-[#23267a]"
                    >
                      <Save className="mr-1 h-3.5 w-3.5" />
                      {savingId === o.id ? 'Saving…' : 'Save'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete ${o.name}`}
                      disabled={savingId !== null}
                      onClick={() => onDelete(o)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-600" />
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function LensesDelivery() {
  const [options, setOptions] = useState<LensOption[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [delivery, setDelivery] = useState<DeliverySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savingDelivery, setSavingDelivery] = useState(false);
  const [freeEnabled, setFreeEnabled] = useState(true);
  const [newOpt, setNewOpt] = useState(EMPTY_NEW);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    setLoading(true);
    setLoadError(null);
    Promise.all([api.admin.lensOptions.list(), api.admin.delivery.get()])
      .then(([opts, settings]) => {
        setOptions(opts);
        setDrafts({});
        setDelivery(settings);
        setFreeEnabled(settings.freeOverKes !== null);
      })
      .catch((e) => setLoadError(errorMessage(e, 'Could not load lens and delivery settings')))
      .finally(() => setLoading(false));
  }, [reloadKey]);

  function setDraft(id: string, patch: Partial<Draft>) {
    const base = options.find((o) => o.id === id);
    if (!base) return;
    setDrafts((prev) => ({ ...prev, [id]: { ...(prev[id] ?? draftOf(base)), ...patch } }));
  }

  function replaceOption(updated: LensOption) {
    setOptions((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[updated.id];
      return next;
    });
  }

  async function saveOption(o: LensOption) {
    const d = drafts[o.id];
    if (!d) return;
    if (!d.name.trim()) {
      toast.error('Name cannot be empty.');
      return;
    }
    setSavingId(o.id);
    try {
      const updated = await api.admin.lensOptions.update(o.id, {
        name: d.name.trim(),
        description: d.description?.trim() ? d.description.trim() : null,
        priceKes: d.priceKes,
        requiresPrescription: d.requiresPrescription,
        active: d.active,
        sort: d.sort,
      });
      replaceOption(updated);
      toast.success(`${updated.name} saved`);
    } catch (e) {
      toastError(e, 'Could not save the option');
    } finally {
      setSavingId(null);
    }
  }

  /** Swap display order with the neighbour (sort values are renumbered 10, 20, …). */
  async function moveOption(o: LensOption, dir: -1 | 1) {
    const rows = options.filter((x) => x.kind === o.kind);
    const i = rows.findIndex((x) => x.id === o.id);
    const j = i + dir;
    if (j < 0 || j >= rows.length) return;
    const reordered = [...rows];
    [reordered[i], reordered[j]] = [reordered[j]!, reordered[i]!];
    setSavingId(o.id);
    try {
      const changed = reordered
        .map((x, idx) => ({ x, sort: (idx + 1) * 10 }))
        .filter(({ x, sort }) => x.sort !== sort);
      const results = await Promise.all(
        changed.map(({ x, sort }) => api.admin.lensOptions.update(x.id, { sort })),
      );
      setOptions((prev) =>
        prev
          .map((x) => results.find((r) => r.id === x.id) ?? x)
          .sort((a, b) => (a.kind === b.kind ? a.sort - b.sort : a.kind === 'vision' ? -1 : 1)),
      );
    } catch (e) {
      toastError(e, 'Could not reorder the options');
    } finally {
      setSavingId(null);
    }
  }

  async function deleteOption(o: LensOption) {
    if (
      !window.confirm(
        `Delete "${o.name}"? Past orders keep their record, but customers will no longer see it. ` +
          'To hide it temporarily, switch it to inactive instead.',
      )
    )
      return;
    setSavingId(o.id);
    try {
      await api.admin.lensOptions.remove(o.id);
      setOptions((prev) => prev.filter((x) => x.id !== o.id));
      toast.success(`${o.name} deleted`);
    } catch (e) {
      toastError(e, 'Could not delete the option');
    } finally {
      setSavingId(null);
    }
  }

  async function createOption() {
    const code = newOpt.code.trim().toLowerCase();
    if (!/^[a-z0-9_]{2,40}$/.test(code)) {
      toast.error('Code: 2–40 lowercase letters, digits or underscores (e.g. polarised).');
      return;
    }
    if (!newOpt.name.trim()) {
      toast.error('Give the option a name.');
      return;
    }
    setCreating(true);
    try {
      const maxSort = Math.max(
        0,
        ...options.filter((o) => o.kind === newOpt.kind).map((o) => o.sort),
      );
      const created = await api.admin.lensOptions.create({
        code,
        kind: newOpt.kind,
        name: newOpt.name.trim(),
        description: newOpt.description.trim() || null,
        priceKes: Math.max(0, Math.round(newOpt.priceKes)),
        requiresPrescription: newOpt.kind === 'vision' ? newOpt.requiresPrescription : false,
        sort: maxSort + 10,
      });
      setOptions((prev) => [...prev, created]);
      setNewOpt(EMPTY_NEW);
      toast.success(`${created.name} added`);
    } catch (e) {
      toastError(e, 'Could not add the option');
    } finally {
      setCreating(false);
    }
  }

  async function saveDelivery() {
    if (!delivery) return;
    setSavingDelivery(true);
    try {
      const saved = await api.admin.delivery.update({
        ...delivery,
        freeOverKes: freeEnabled ? (delivery.freeOverKes ?? 5000) : null,
      });
      setDelivery(saved);
      setFreeEnabled(saved.freeOverKes !== null);
      toast.success('Delivery settings saved');
    } catch (e) {
      toastError(e, 'Could not save delivery settings');
    } finally {
      setSavingDelivery(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1A1A2E]">Lenses &amp; delivery</h1>
        <p className="text-sm text-gray-500">
          What customers can choose when buying a frame, and what delivery costs. Changes apply to
          the next checkout; orders already placed keep the prices they were charged.
        </p>
      </div>

      <LoadError message={loadError} onRetry={() => setReloadKey((k) => k + 1)} />

      {delivery && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Truck className="h-5 w-5 text-[#2E3192]" /> Delivery
            </CardTitle>
            <CardDescription>
              Home delivery costs the flat fee unless the order subtotal (frames + lenses, before
              promo discounts) reaches the free-delivery amount. Store pickup is always free.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="flat-fee">Flat delivery fee (KES)</Label>
              <Input
                id="flat-fee"
                type="number"
                min={0}
                step={50}
                value={delivery.flatFeeKes}
                onChange={(e) =>
                  setDelivery({
                    ...delivery,
                    flatFeeKes: Math.max(0, Math.round(Number(e.target.value))),
                  })
                }
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="free-over">Free delivery over (KES)</Label>
                <span className="flex items-center gap-2 text-xs text-gray-500">
                  <Switch
                    aria-label="Offer free delivery over an amount"
                    checked={freeEnabled}
                    onCheckedChange={setFreeEnabled}
                  />
                  {freeEnabled ? 'On' : 'Off'}
                </span>
              </div>
              <Input
                id="free-over"
                type="number"
                min={0}
                step={500}
                disabled={!freeEnabled}
                value={delivery.freeOverKes ?? 5000}
                onChange={(e) =>
                  setDelivery({
                    ...delivery,
                    freeOverKes: Math.max(0, Math.round(Number(e.target.value))),
                  })
                }
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <p className="text-sm font-medium">Store pickup</p>
                <p className="text-xs text-gray-500">Customers can collect free from a branch.</p>
              </div>
              <Switch
                aria-label="Store pickup"
                checked={delivery.pickupInStore}
                onCheckedChange={(v) => setDelivery({ ...delivery, pickupInStore: v })}
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <p className="text-sm font-medium">Nairobi same-day delivery</p>
                <p className="text-xs text-gray-500">
                  Shown to customers; does not change the fee.
                </p>
              </div>
              <Switch
                aria-label="Nairobi same-day delivery"
                checked={delivery.nairobiSameDay}
                onCheckedChange={(v) => setDelivery({ ...delivery, nairobiSameDay: v })}
              />
            </div>
            <div className="sm:col-span-2">
              <Button
                onClick={saveDelivery}
                disabled={savingDelivery}
                className="bg-[#2E3192] hover:bg-[#23267a]"
              >
                <Save className="mr-1 h-4 w-4" />
                {savingDelivery ? 'Saving…' : 'Save delivery settings'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {(['vision', 'coating'] as const).map((kind) => (
        <Card key={kind}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Glasses className="h-5 w-5 text-[#2E3192]" />
              {kind === 'vision' ? 'Lens types' : 'Lens coatings'}
            </CardTitle>
            <CardDescription>
              {kind === 'vision'
                ? 'Customers pick exactly one. "Needs prescription" asks them to upload, pick a saved one, or send it later. Frame only (code frame_only) cannot take coatings.'
                : 'Optional extras, any number per pair. Prices are added on top of the lens type.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <OptionTable
              kind={kind}
              options={options}
              drafts={drafts}
              setDraft={setDraft}
              onSave={saveOption}
              onMove={moveOption}
              onDelete={deleteOption}
              savingId={savingId}
            />
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Plus className="h-5 w-5 text-[#2E3192]" /> Add an option
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="new-kind">Type</Label>
            <select
              id="new-kind"
              value={newOpt.kind}
              onChange={(e) => setNewOpt({ ...newOpt, kind: e.target.value as LensOptionKind })}
              className="h-9 w-full rounded-md border bg-white px-3 text-sm"
            >
              <option value="vision">Lens type</option>
              <option value="coating">Coating</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-code">Code</Label>
            <Input
              id="new-code"
              placeholder="polarised"
              value={newOpt.code}
              onChange={(e) => setNewOpt({ ...newOpt, code: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-name">Name</Label>
            <Input
              id="new-name"
              placeholder="Polarised"
              value={newOpt.name}
              onChange={(e) => setNewOpt({ ...newOpt, name: e.target.value })}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="new-desc">Description</Label>
            <Input
              id="new-desc"
              value={newOpt.description}
              onChange={(e) => setNewOpt({ ...newOpt, description: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-price">Price (KES)</Label>
            <Input
              id="new-price"
              type="number"
              min={0}
              step={50}
              value={newOpt.priceKes}
              onChange={(e) => setNewOpt({ ...newOpt, priceKes: Number(e.target.value) })}
            />
          </div>
          {newOpt.kind === 'vision' && (
            <div className="flex items-center gap-2">
              <Switch
                id="new-rx"
                checked={newOpt.requiresPrescription}
                onCheckedChange={(v) => setNewOpt({ ...newOpt, requiresPrescription: v })}
              />
              <Label htmlFor="new-rx">Needs prescription</Label>
            </div>
          )}
          <div className="sm:col-span-3">
            <Button
              onClick={createOption}
              disabled={creating}
              className="bg-[#2E3192] hover:bg-[#23267a]"
            >
              <Plus className="mr-1 h-4 w-4" />
              {creating ? 'Adding…' : 'Add option'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
