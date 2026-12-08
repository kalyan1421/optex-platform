'use client';
import { useEffect, useState } from 'react';
import { MapPin, Pencil, Plus, Trash2, Truck } from 'lucide-react';
import { toast } from 'sonner';
import type {
  CreateDeliveryZoneInput,
  CreatePickupStationInput,
  DeliveryZone,
  PickupStation,
} from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { Skeleton } from '../ui/skeleton';
import { Textarea } from '../ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { api } from '../../lib/api';
import { LoadError, errorMessage, toastError } from '@/lib/feedback';
import { formatKes } from '@optex/ui';

/**
 * Settings → Delivery zones (SPEC-12 F, migrations 0106–0107, permission
 * `settings.write`).
 *
 * Zones price home delivery by county; pickup stations (Wells Fargo by
 * default) take their zone's fee. With no active zone the flat fee on the
 * Lenses & Delivery page applies everywhere, exactly as before — and a county
 * no active zone lists keeps the flat fee too. Every save is audit-logged.
 */

interface ZoneForm {
  name: string;
  counties: string;
  feeKes: string;
  freeFromKes: string;
  sameDayAvailable: boolean;
  sameDayFeeKes: string;
  sameDayCutoff: string;
  active: boolean;
}

interface StationForm {
  zoneId: string;
  name: string;
  address: string;
  provider: string;
  lat: string;
  lng: string;
  active: boolean;
}

const EMPTY_ZONE: ZoneForm = {
  name: '',
  counties: '',
  feeKes: '300',
  freeFromKes: '',
  sameDayAvailable: false,
  sameDayFeeKes: '',
  sameDayCutoff: '',
  active: true,
};

const EMPTY_STATION: StationForm = {
  zoneId: '',
  name: '',
  address: '',
  provider: 'Wells Fargo',
  lat: '',
  lng: '',
  active: true,
};

const optionalInt = (v: string): number | null =>
  v.trim() === '' ? null : Math.max(0, Math.round(Number(v)));
const optionalNum = (v: string): number | null => (v.trim() === '' ? null : Number(v));

function zoneToForm(z: DeliveryZone): ZoneForm {
  return {
    name: z.name,
    counties: z.counties.join(', '),
    feeKes: String(z.feeKes),
    freeFromKes: z.freeFromKes === null ? '' : String(z.freeFromKes),
    sameDayAvailable: z.sameDayAvailable,
    sameDayFeeKes: z.sameDayFeeKes === null ? '' : String(z.sameDayFeeKes),
    sameDayCutoff: z.sameDayCutoff ?? '',
    active: z.active,
  };
}

function stationToForm(s: PickupStation): StationForm {
  return {
    zoneId: s.zoneId,
    name: s.name,
    address: s.address,
    provider: s.provider,
    lat: s.lat === null ? '' : String(s.lat),
    lng: s.lng === null ? '' : String(s.lng),
    active: s.active,
  };
}

function formToZoneInput(f: ZoneForm): CreateDeliveryZoneInput {
  return {
    name: f.name.trim(),
    counties: f.counties
      .split(/[,\n]/)
      .map((c) => c.trim())
      .filter(Boolean),
    feeKes: Math.max(0, Math.round(Number(f.feeKes) || 0)),
    freeFromKes: optionalInt(f.freeFromKes),
    sameDayAvailable: f.sameDayAvailable,
    sameDayFeeKes: f.sameDayAvailable ? optionalInt(f.sameDayFeeKes) : null,
    sameDayCutoff: f.sameDayAvailable && f.sameDayCutoff ? f.sameDayCutoff : null,
    active: f.active,
  };
}

function formToStationInput(f: StationForm): CreatePickupStationInput {
  return {
    zoneId: f.zoneId,
    name: f.name.trim(),
    address: f.address.trim(),
    provider: f.provider.trim() || 'Wells Fargo',
    lat: optionalNum(f.lat),
    lng: optionalNum(f.lng),
    active: f.active,
  };
}

export function DeliveryZones() {
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [stations, setStations] = useState<PickupStation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);

  // `null` = closed; `{ id: null }` = creating.
  const [zoneEdit, setZoneEdit] = useState<{ id: string | null; form: ZoneForm } | null>(null);
  const [stationEdit, setStationEdit] = useState<{ id: string | null; form: StationForm } | null>(
    null,
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([api.admin.deliveryZones.listZones(), api.admin.deliveryZones.listStations()])
      .then(([z, s]) => {
        if (cancelled) return;
        setZones(z);
        setStations(s);
        setLoadError(null);
      })
      .catch((e) => {
        if (!cancelled) setLoadError(errorMessage(e, 'Could not load delivery zones'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const reload = () => setReloadKey((k) => k + 1);
  const activeZones = zones.filter((z) => z.active);

  async function saveZone() {
    if (!zoneEdit) return;
    const input = formToZoneInput(zoneEdit.form);
    if (!input.name) return void toast.error('Give the zone a name.');
    if (input.counties.length === 0) return void toast.error('List at least one county.');
    if (input.sameDayCutoff && !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.sameDayCutoff)) {
      return void toast.error('Same-day cutoff must be HH:MM (24-hour), e.g. 14:00.');
    }
    setSaving(true);
    try {
      if (zoneEdit.id) {
        await api.admin.deliveryZones.updateZone(zoneEdit.id, input);
        toast.success(`${input.name} saved`);
      } else {
        await api.admin.deliveryZones.createZone(input);
        toast.success(`${input.name} added`);
      }
      setZoneEdit(null);
      reload();
    } catch (e) {
      toastError(e, 'Could not save the zone');
    } finally {
      setSaving(false);
    }
  }

  async function deleteZone(z: DeliveryZone) {
    if (
      !window.confirm(
        `Delete the zone "${z.name}"? Its counties go back to the flat fee. ` +
          'To pause it instead, switch it to inactive.',
      )
    )
      return;
    try {
      await api.admin.deliveryZones.removeZone(z.id);
      toast.success(`${z.name} deleted`);
      reload();
    } catch (e) {
      toastError(e, 'Could not delete the zone');
    }
  }

  async function saveStation() {
    if (!stationEdit) return;
    const input = formToStationInput(stationEdit.form);
    if (!input.zoneId) return void toast.error('Choose the zone this station is in.');
    if (!input.name || !input.address) return void toast.error('Name and address are required.');
    setSaving(true);
    try {
      if (stationEdit.id) {
        await api.admin.deliveryZones.updateStation(stationEdit.id, input);
        toast.success(`${input.name} saved`);
      } else {
        await api.admin.deliveryZones.createStation(input);
        toast.success(`${input.name} added`);
      }
      setStationEdit(null);
      reload();
    } catch (e) {
      toastError(e, 'Could not save the station');
    } finally {
      setSaving(false);
    }
  }

  async function deleteStation(s: PickupStation) {
    if (!window.confirm(`Delete the pickup station "${s.name}"?`)) return;
    try {
      await api.admin.deliveryZones.removeStation(s.id);
      toast.success(`${s.name} deleted`);
      reload();
    } catch (e) {
      toastError(e, 'Could not delete the station');
    }
  }

  if (loading && zones.length === 0 && stations.length === 0) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  const setZoneForm = (patch: Partial<ZoneForm>) =>
    setZoneEdit((z) => (z ? { ...z, form: { ...z.form, ...patch } } : z));
  const setStationForm = (patch: Partial<StationForm>) =>
    setStationEdit((s) => (s ? { ...s, form: { ...s.form, ...patch } } : s));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1A1A2E]">Delivery zones</h1>
        <p className="text-sm text-gray-500">
          Price home delivery by county, offer same-day delivery, and list courier pickup stations.
          With no active zone, every order pays the flat fee set on Lenses &amp; Delivery. A county
          no active zone lists also pays the flat fee.
        </p>
      </div>

      <LoadError message={loadError} onRetry={reload} />

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Truck className="h-5 w-5 text-[#2E3192]" /> Zones
            </CardTitle>
            <CardDescription>
              A county can be in one active zone. Same-day is offered while Nairobi time is before
              the cutoff, and its fee is added to the zone fee.
            </CardDescription>
          </div>
          <Button onClick={() => setZoneEdit({ id: null, form: EMPTY_ZONE })}>
            <Plus className="mr-1 h-4 w-4" /> Add zone
          </Button>
        </CardHeader>
        <CardContent>
          {zones.length === 0 ? (
            <p className="text-sm text-gray-400">
              No zones yet — every order pays the flat delivery fee.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-gray-500">
                    <th className="py-2 pr-2">Zone</th>
                    <th className="py-2 pr-2">Counties</th>
                    <th className="py-2 pr-2">Fee</th>
                    <th className="py-2 pr-2">Free from</th>
                    <th className="py-2 pr-2">Same-day</th>
                    <th className="py-2 pr-2">Status</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {zones.map((z) => (
                    <tr key={z.id} className="border-b align-top last:border-0">
                      <td className="py-3 pr-2 font-medium">{z.name}</td>
                      <td className="py-3 pr-2 text-gray-600">{z.counties.join(', ')}</td>
                      <td className="py-3 pr-2">{formatKes(z.feeKes)}</td>
                      <td className="py-3 pr-2">
                        {z.freeFromKes === null ? '—' : formatKes(z.freeFromKes)}
                      </td>
                      <td className="py-3 pr-2">
                        {z.sameDayAvailable
                          ? `+${formatKes(z.sameDayFeeKes ?? 0)}${z.sameDayCutoff ? `, before ${z.sameDayCutoff}` : ''}`
                          : 'No'}
                      </td>
                      <td className="py-3 pr-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${z.active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}
                        >
                          {z.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Edit ${z.name}`}
                          onClick={() => setZoneEdit({ id: z.id, form: zoneToForm(z) })}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete ${z.name}`}
                          onClick={() => deleteZone(z)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-red-600" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-[#2E3192]" /> Pickup stations
            </CardTitle>
            <CardDescription>
              Courier pickup points customers can collect from. A station order pays its zone&apos;s
              fee. A station that has been used cannot be deleted; switch it to inactive.
            </CardDescription>
          </div>
          <Button
            disabled={activeZones.length === 0}
            title={activeZones.length === 0 ? 'Add an active zone first' : undefined}
            onClick={() =>
              setStationEdit({
                id: null,
                form: { ...EMPTY_STATION, zoneId: activeZones[0]?.id ?? '' },
              })
            }
          >
            <Plus className="mr-1 h-4 w-4" /> Add station
          </Button>
        </CardHeader>
        <CardContent>
          {stations.length === 0 ? (
            <p className="text-sm text-gray-400">No pickup stations yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-gray-500">
                    <th className="py-2 pr-2">Station</th>
                    <th className="py-2 pr-2">Address</th>
                    <th className="py-2 pr-2">Provider</th>
                    <th className="py-2 pr-2">Zone</th>
                    <th className="py-2 pr-2">Status</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {stations.map((s) => (
                    <tr key={s.id} className="border-b align-top last:border-0">
                      <td className="py-3 pr-2 font-medium">{s.name}</td>
                      <td className="py-3 pr-2 text-gray-600">{s.address}</td>
                      <td className="py-3 pr-2">{s.provider}</td>
                      <td className="py-3 pr-2">{s.zoneName ?? '—'}</td>
                      <td className="py-3 pr-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${s.active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}
                        >
                          {s.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Edit ${s.name}`}
                          onClick={() => setStationEdit({ id: s.id, form: stationToForm(s) })}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete ${s.name}`}
                          onClick={() => deleteStation(s)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-red-600" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Zone dialog */}
      <Dialog open={zoneEdit !== null} onOpenChange={(open) => !open && setZoneEdit(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{zoneEdit?.id ? 'Edit zone' : 'Add zone'}</DialogTitle>
            <DialogDescription>
              Fees are whole KES. Leave &quot;Free from&quot; empty for no free delivery in this
              zone.
            </DialogDescription>
          </DialogHeader>
          {zoneEdit && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="zone-name">Name</Label>
                <Input
                  id="zone-name"
                  value={zoneEdit.form.name}
                  onChange={(e) => setZoneForm({ name: e.target.value })}
                  placeholder="Nairobi Metro"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="zone-counties">Counties (comma-separated)</Label>
                <Textarea
                  id="zone-counties"
                  rows={2}
                  value={zoneEdit.form.counties}
                  onChange={(e) => setZoneForm({ counties: e.target.value })}
                  placeholder="Nairobi, Kiambu"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="zone-fee">Delivery fee (KES)</Label>
                <Input
                  id="zone-fee"
                  type="number"
                  min={0}
                  step={50}
                  value={zoneEdit.form.feeKes}
                  onChange={(e) => setZoneForm({ feeKes: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="zone-free">Free from (KES)</Label>
                <Input
                  id="zone-free"
                  type="number"
                  min={0}
                  step={500}
                  value={zoneEdit.form.freeFromKes}
                  onChange={(e) => setZoneForm({ freeFromKes: e.target.value })}
                  placeholder="Never"
                />
              </div>
              <div className="flex items-center gap-3 sm:col-span-2">
                <Switch
                  id="zone-same-day"
                  checked={zoneEdit.form.sameDayAvailable}
                  onCheckedChange={(v) => setZoneForm({ sameDayAvailable: v })}
                />
                <Label htmlFor="zone-same-day">Offer same-day delivery</Label>
              </div>
              {zoneEdit.form.sameDayAvailable && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="zone-same-day-fee">Same-day extra fee (KES)</Label>
                    <Input
                      id="zone-same-day-fee"
                      type="number"
                      min={0}
                      step={50}
                      value={zoneEdit.form.sameDayFeeKes}
                      onChange={(e) => setZoneForm({ sameDayFeeKes: e.target.value })}
                      placeholder="0"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="zone-cutoff">Order before (Nairobi time)</Label>
                    <Input
                      id="zone-cutoff"
                      type="time"
                      value={zoneEdit.form.sameDayCutoff}
                      onChange={(e) => setZoneForm({ sameDayCutoff: e.target.value })}
                    />
                  </div>
                </>
              )}
              <div className="flex items-center gap-3 sm:col-span-2">
                <Switch
                  id="zone-active"
                  checked={zoneEdit.form.active}
                  onCheckedChange={(v) => setZoneForm({ active: v })}
                />
                <Label htmlFor="zone-active">Active</Label>
              </div>
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button variant="outline" onClick={() => setZoneEdit(null)} disabled={saving}>
                  Cancel
                </Button>
                <Button onClick={saveZone} disabled={saving}>
                  {saving ? 'Saving…' : 'Save zone'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Station dialog */}
      <Dialog open={stationEdit !== null} onOpenChange={(open) => !open && setStationEdit(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {stationEdit?.id ? 'Edit pickup station' : 'Add pickup station'}
            </DialogTitle>
            <DialogDescription>Entered by hand; there is no courier integration.</DialogDescription>
          </DialogHeader>
          {stationEdit && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="station-zone">Zone</Label>
                <select
                  id="station-zone"
                  className="h-9 w-full rounded-md border border-gray-200 bg-white px-3 text-sm"
                  value={stationEdit.form.zoneId}
                  onChange={(e) => setStationForm({ zoneId: e.target.value })}
                >
                  <option value="">Select a zone</option>
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.active ? z.name : `${z.name} (inactive)`}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="station-name">Name</Label>
                <Input
                  id="station-name"
                  value={stationEdit.form.name}
                  onChange={(e) => setStationForm({ name: e.target.value })}
                  placeholder="Westlands"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="station-provider">Provider</Label>
                <Input
                  id="station-provider"
                  value={stationEdit.form.provider}
                  onChange={(e) => setStationForm({ provider: e.target.value })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="station-address">Address</Label>
                <Input
                  id="station-address"
                  value={stationEdit.form.address}
                  onChange={(e) => setStationForm({ address: e.target.value })}
                  placeholder="Sarit Centre, Westlands"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="station-lat">Latitude (optional)</Label>
                <Input
                  id="station-lat"
                  type="number"
                  step="any"
                  value={stationEdit.form.lat}
                  onChange={(e) => setStationForm({ lat: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="station-lng">Longitude (optional)</Label>
                <Input
                  id="station-lng"
                  type="number"
                  step="any"
                  value={stationEdit.form.lng}
                  onChange={(e) => setStationForm({ lng: e.target.value })}
                />
              </div>
              <div className="flex items-center gap-3 sm:col-span-2">
                <Switch
                  id="station-active"
                  checked={stationEdit.form.active}
                  onCheckedChange={(v) => setStationForm({ active: v })}
                />
                <Label htmlFor="station-active">Active</Label>
              </div>
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button variant="outline" onClick={() => setStationEdit(null)} disabled={saving}>
                  Cancel
                </Button>
                <Button onClick={saveStation} disabled={saving}>
                  {saving ? 'Saving…' : 'Save station'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
