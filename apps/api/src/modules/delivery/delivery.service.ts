import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { LensesService } from '../lenses/lenses.service';
import type {
  CreateDeliveryZoneDto,
  CreatePickupStationDto,
  UpdateDeliveryZoneDto,
  UpdatePickupStationDto,
} from './dto/delivery-zone.dto';
import {
  cleanCounties,
  cutoffHhMm,
  overlappingCounties,
  sortZones,
  toOptionsView,
  type DeliveryOptionsView,
  type DeliveryZoneRow,
  type PickupStationRow,
} from './delivery-rules';

/** Admin view of a zone (all fields, inactive included). */
export interface DeliveryZoneView {
  id: string;
  name: string;
  counties: string[];
  feeKes: number;
  freeFromKes: number | null;
  sameDayAvailable: boolean;
  sameDayFeeKes: number | null;
  sameDayCutoff: string | null;
  active: boolean;
  stationCount: number;
}

/** Admin view of a pickup station. */
export interface PickupStationView {
  id: string;
  zoneId: string;
  zoneName: string | null;
  name: string;
  address: string;
  provider: string;
  lat: number | null;
  lng: number | null;
  active: boolean;
}

/** What `delivery_quote()` (0107) decided for a checkout. */
export interface DeliveryQuote {
  feeKes: number;
  zoneId: string | null;
  stationId: string | null;
  sameDay: boolean;
}

/** Inputs to {@link DeliveryService.quote}. */
export interface DeliveryQuoteInput {
  subtotalKes: number;
  option: 'delivery' | 'pickup' | 'station';
  county: string | null;
  stationId: string | null;
  sameDay: boolean;
}

const ZONE_COLUMNS =
  'id, name, counties, fee_kes, free_from_kes, same_day_available, same_day_fee_kes, same_day_cutoff, active';
const STATION_COLUMNS = 'id, zone_id, name, address, provider, lat, lng, active';

/** Postgres foreign-key violation: the row is still referenced. */
const FK_VIOLATION = '23503';

/**
 * SPEC-12 F: delivery zones and pickup stations (migration 0106). The fee is
 * never computed here: `delivery_quote()` (0107) is the one implementation,
 * used by `place_order` and by {@link quote}. This service serves the options
 * the clients display and the admin CRUD behind `/settings/delivery`.
 */
@Injectable()
export class DeliveryService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
    private readonly lenses: LensesService,
  ) {}

  // ─── Public ────────────────────────────────────────────────────────────────

  /** Active zones and stations plus the flat-fee settings. */
  async options(now: Date = new Date()): Promise<DeliveryOptionsView> {
    const [settings, zones, stations] = await Promise.all([
      this.lenses.settingsRow(),
      this.zoneRows(true),
      this.stationRows(true),
    ]);
    return toOptionsView(settings, zones, stations, now);
  }

  /**
   * The fee `place_order` would charge, from the same SQL function. Raises the
   * same customer-readable 400 for an unavailable station or same-day choice.
   */
  async quote(input: DeliveryQuoteInput): Promise<DeliveryQuote> {
    const { data, error } = await this.supabase.client.rpc('delivery_quote', {
      p_subtotal: input.subtotalKes,
      p_delivery_option: input.option,
      p_county: input.county,
      p_station_id: input.stationId,
      p_same_day: input.sameDay,
    });
    if (error) throw toHttpException(error);
    const q = (data ?? {}) as {
      fee_kes?: number | string;
      zone_id?: string | null;
      station_id?: string | null;
      same_day?: boolean;
    };
    return {
      feeKes: Number(q.fee_kes ?? 0),
      zoneId: q.zone_id ?? null,
      stationId: q.station_id ?? null,
      sameDay: q.same_day === true,
    };
  }

  // ─── Admin: zones ──────────────────────────────────────────────────────────

  async listZones(): Promise<DeliveryZoneView[]> {
    const [zones, stations] = await Promise.all([this.zoneRows(false), this.stationRows(false)]);
    return sortZones(zones).map((z) =>
      toZoneView(z, stations.filter((s) => s.zone_id === z.id).length),
    );
  }

  async createZone(dto: CreateDeliveryZoneDto, actor: AuthUser): Promise<DeliveryZoneView> {
    const row = {
      name: dto.name.trim(),
      counties: cleanCounties(dto.counties),
      fee_kes: dto.feeKes,
      free_from_kes: dto.freeFromKes ?? null,
      same_day_available: dto.sameDayAvailable ?? false,
      same_day_fee_kes: dto.sameDayFeeKes ?? null,
      same_day_cutoff: dto.sameDayCutoff ?? null,
      active: dto.active ?? true,
    };
    await this.assertNoOverlap({ counties: row.counties, active: row.active });
    const { data, error } = await this.supabase.client
      .from('delivery_zones')
      .insert(row)
      .select(ZONE_COLUMNS)
      .single();
    if (error) throw toHttpException(error);
    const after = toZoneView(data as DeliveryZoneRow, 0);
    await this.auditLog.record({
      actor,
      action: 'delivery_zones.create',
      resourceType: 'delivery_zones',
      resourceId: after.id,
      after,
    });
    return after;
  }

  async updateZone(
    id: string,
    dto: UpdateDeliveryZoneDto,
    actor: AuthUser,
  ): Promise<DeliveryZoneView> {
    const before = await this.findZone(id);
    const patch: Record<string, unknown> = {};
    if (dto.name !== undefined) patch.name = dto.name.trim();
    if (dto.counties !== undefined) patch.counties = cleanCounties(dto.counties);
    if (dto.feeKes !== undefined) patch.fee_kes = dto.feeKes;
    if (dto.freeFromKes !== undefined) patch.free_from_kes = dto.freeFromKes;
    if (dto.sameDayAvailable !== undefined) patch.same_day_available = dto.sameDayAvailable;
    if (dto.sameDayFeeKes !== undefined) patch.same_day_fee_kes = dto.sameDayFeeKes;
    if (dto.sameDayCutoff !== undefined) patch.same_day_cutoff = dto.sameDayCutoff;
    if (dto.active !== undefined) patch.active = dto.active;
    patch.updated_at = new Date().toISOString();

    await this.assertNoOverlap({
      id,
      counties: (patch.counties as string[] | undefined) ?? before.counties,
      active: (patch.active as boolean | undefined) ?? before.active,
    });

    const { data, error } = await this.supabase.client
      .from('delivery_zones')
      .update(patch)
      .eq('id', id)
      .select(ZONE_COLUMNS)
      .single();
    if (error) throw toHttpException(error);
    const after = toZoneView(data as DeliveryZoneRow, before.stationCount);
    await this.auditLog.record({
      actor,
      action: 'delivery_zones.update',
      resourceType: 'delivery_zones',
      resourceId: id,
      before,
      after,
    });
    return after;
  }

  /** Hard delete; refused (409) while stations or orders reference the zone. */
  async deleteZone(id: string, actor: AuthUser): Promise<{ id: string; deleted: true }> {
    const before = await this.findZone(id);
    const { error } = await this.supabase.client.from('delivery_zones').delete().eq('id', id);
    if (error) {
      if (error.code === FK_VIOLATION) {
        throw new ConflictException({
          code: 'DELIVERY_ZONE_IN_USE',
          message:
            'This zone has pickup stations or orders. Remove its stations, or deactivate it instead.',
        });
      }
      throw toHttpException(error);
    }
    await this.auditLog.record({
      actor,
      action: 'delivery_zones.delete',
      resourceType: 'delivery_zones',
      resourceId: id,
      before,
    });
    return { id, deleted: true };
  }

  // ─── Admin: stations ───────────────────────────────────────────────────────

  async listStations(): Promise<PickupStationView[]> {
    const [zones, stations] = await Promise.all([this.zoneRows(false), this.stationRows(false)]);
    const names = new Map(zones.map((z) => [z.id, z.name]));
    return stations
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .map((s) => toStationView(s, names.get(s.zone_id) ?? null));
  }

  async createStation(dto: CreatePickupStationDto, actor: AuthUser): Promise<PickupStationView> {
    const zone = await this.findZone(dto.zoneId);
    const { data, error } = await this.supabase.client
      .from('pickup_stations')
      .insert({
        zone_id: dto.zoneId,
        name: dto.name.trim(),
        address: dto.address.trim(),
        provider: dto.provider?.trim() || 'Wells Fargo',
        lat: dto.lat ?? null,
        lng: dto.lng ?? null,
        active: dto.active ?? true,
      })
      .select(STATION_COLUMNS)
      .single();
    if (error) throw toHttpException(error);
    const after = toStationView(data as PickupStationRow, zone.name);
    await this.auditLog.record({
      actor,
      action: 'pickup_stations.create',
      resourceType: 'pickup_stations',
      resourceId: after.id,
      after,
    });
    return after;
  }

  async updateStation(
    id: string,
    dto: UpdatePickupStationDto,
    actor: AuthUser,
  ): Promise<PickupStationView> {
    const before = await this.findStation(id);
    const zoneName =
      dto.zoneId !== undefined && dto.zoneId !== before.zoneId
        ? (await this.findZone(dto.zoneId)).name
        : before.zoneName;
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (dto.zoneId !== undefined) patch.zone_id = dto.zoneId;
    if (dto.name !== undefined) patch.name = dto.name.trim();
    if (dto.address !== undefined) patch.address = dto.address.trim();
    if (dto.provider !== undefined) patch.provider = dto.provider.trim() || 'Wells Fargo';
    if (dto.lat !== undefined) patch.lat = dto.lat;
    if (dto.lng !== undefined) patch.lng = dto.lng;
    if (dto.active !== undefined) patch.active = dto.active;
    const { data, error } = await this.supabase.client
      .from('pickup_stations')
      .update(patch)
      .eq('id', id)
      .select(STATION_COLUMNS)
      .single();
    if (error) throw toHttpException(error);
    const after = toStationView(data as PickupStationRow, zoneName);
    await this.auditLog.record({
      actor,
      action: 'pickup_stations.update',
      resourceType: 'pickup_stations',
      resourceId: id,
      before,
      after,
    });
    return after;
  }

  /** Hard delete; refused (409) once an order used the station. */
  async deleteStation(id: string, actor: AuthUser): Promise<{ id: string; deleted: true }> {
    const before = await this.findStation(id);
    const { error } = await this.supabase.client.from('pickup_stations').delete().eq('id', id);
    if (error) {
      if (error.code === FK_VIOLATION) {
        throw new ConflictException({
          code: 'PICKUP_STATION_IN_USE',
          message: 'Orders have used this station. Deactivate it instead.',
        });
      }
      throw toHttpException(error);
    }
    await this.auditLog.record({
      actor,
      action: 'pickup_stations.delete',
      resourceType: 'pickup_stations',
      resourceId: id,
      before,
    });
    return { id, deleted: true };
  }

  // ─── Internals ─────────────────────────────────────────────────────────────

  private async zoneRows(activeOnly: boolean): Promise<DeliveryZoneRow[]> {
    let q = this.supabase.client.from('delivery_zones').select(ZONE_COLUMNS);
    if (activeOnly) q = q.eq('active', true);
    const { data, error } = await q;
    if (error) throw toHttpException(error);
    return (data ?? []) as DeliveryZoneRow[];
  }

  private async stationRows(activeOnly: boolean): Promise<PickupStationRow[]> {
    let q = this.supabase.client.from('pickup_stations').select(STATION_COLUMNS);
    if (activeOnly) q = q.eq('active', true);
    const { data, error } = await q;
    if (error) throw toHttpException(error);
    return (data ?? []) as PickupStationRow[];
  }

  private async findZone(id: string): Promise<DeliveryZoneView> {
    const { data, error } = await this.supabase.client
      .from('delivery_zones')
      .select(ZONE_COLUMNS)
      .eq('id', id)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Delivery zone not found.');
    const { count } = await this.supabase.client
      .from('pickup_stations')
      .select('id', { count: 'exact', head: true })
      .eq('zone_id', id);
    return toZoneView(data as DeliveryZoneRow, count ?? 0);
  }

  private async findStation(id: string): Promise<PickupStationView> {
    const { data, error } = await this.supabase.client
      .from('pickup_stations')
      .select(`${STATION_COLUMNS}, zone:delivery_zones ( name )`)
      .eq('id', id)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Pickup station not found.');
    const row = data as unknown as PickupStationRow & { zone: { name: string } | null };
    return toStationView(row, row.zone?.name ?? null);
  }

  private async assertNoOverlap(candidate: {
    id?: string;
    counties: string[];
    active: boolean;
  }): Promise<void> {
    const clashes = overlappingCounties(candidate, await this.zoneRows(true));
    if (clashes.length) {
      throw new ConflictException({
        code: 'DELIVERY_ZONE_OVERLAP',
        message: `Already in another active zone: ${clashes
          .map((c) => `${c.county} (${c.zone})`)
          .join(', ')}. A county can belong to one active zone.`,
      });
    }
  }
}

function toZoneView(z: DeliveryZoneRow, stationCount: number): DeliveryZoneView {
  return {
    id: z.id,
    name: z.name,
    counties: z.counties ?? [],
    feeKes: Number(z.fee_kes),
    freeFromKes: z.free_from_kes === null ? null : Number(z.free_from_kes),
    sameDayAvailable: z.same_day_available,
    sameDayFeeKes: z.same_day_fee_kes === null ? null : Number(z.same_day_fee_kes),
    sameDayCutoff: cutoffHhMm(z.same_day_cutoff),
    active: z.active,
    stationCount,
  };
}

function toStationView(s: PickupStationRow, zoneName: string | null): PickupStationView {
  return {
    id: s.id,
    zoneId: s.zone_id,
    zoneName,
    name: s.name,
    address: s.address,
    provider: s.provider,
    lat: s.lat === null ? null : Number(s.lat),
    lng: s.lng === null ? null : Number(s.lng),
    active: s.active,
  };
}
