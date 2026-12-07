import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import type {
  CreateLensOptionDto,
  UpdateDeliverySettingsDto,
  UpdateLensOptionDto,
} from './dto/lens-option.dto';
import {
  DEFAULT_DELIVERY_SETTINGS,
  type DeliverySettingsRow,
  type LensOptionRow,
} from './lens-pricing';

/** API shape of a lens option (camelCase at the boundary). */
export interface LensOptionView {
  id: string;
  code: string;
  kind: 'vision' | 'coating';
  name: string;
  description: string | null;
  priceKes: number;
  requiresPrescription: boolean;
  sort: number;
  active: boolean;
}

/** API shape of the delivery settings. */
export interface DeliverySettingsView {
  flatFeeKes: number;
  freeOverKes: number | null;
  nairobiSameDay: boolean;
  pickupInStore: boolean;
}

/**
 * True when PostgREST/Postgres says the table does not exist — the API was
 * deployed before migration 0058. The cart must keep working (frames only,
 * historic 300 KES fee) rather than fail outright.
 */
function isMissingTable(error: { code?: string | null }): boolean {
  return error.code === '42P01' || error.code === 'PGRST205';
}

const OPTION_COLUMNS =
  'id, code, kind, name, description, price_kes, requires_prescription, sort, active';

export function toLensOptionView(r: LensOptionRow): LensOptionView {
  return {
    id: r.id,
    code: r.code,
    kind: r.kind,
    name: r.name,
    description: r.description,
    priceKes: Number(r.price_kes),
    requiresPrescription: r.requires_prescription,
    sort: r.sort,
    active: r.active,
  };
}

export function toDeliverySettingsView(r: DeliverySettingsRow): DeliverySettingsView {
  return {
    flatFeeKes: Number(r.flat_fee_kes),
    freeOverKes: r.free_over_kes === null ? null : Number(r.free_over_kes),
    nairobiSameDay: r.nairobi_same_day,
    pickupInStore: r.pickup_in_store,
  };
}

/**
 * Lens options (migration 0058) and delivery settings: public reads for the
 * storefront/app, Super-Admin writes (`settings.write`), and the raw rows the
 * cart and checkout price against. Reads are not cached: both tables are a
 * handful of rows and an admin price change must show on the next cart read.
 */
@Injectable()
export class LensesService {
  private readonly logger = new Logger(LensesService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  /** Every option (active and not), for pricing and admin. */
  async allOptionRows(): Promise<LensOptionRow[]> {
    const { data, error } = await this.supabase.client
      .from('lens_options')
      .select(OPTION_COLUMNS)
      .order('kind')
      .order('sort')
      .order('name');
    if (error) {
      if (isMissingTable(error)) {
        this.logger.warn('lens_options table missing — is migration 0058 applied?');
        return [];
      }
      throw toHttpException(error);
    }
    return (data ?? []) as LensOptionRow[];
  }

  /** Public: active options, vision first then coatings, each by sort. */
  async listActive(): Promise<LensOptionView[]> {
    const rows = await this.allOptionRows();
    return rows
      .filter((r) => r.active)
      .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'vision' ? -1 : 1))
      .map(toLensOptionView);
  }

  async listAll(): Promise<LensOptionView[]> {
    const rows = await this.allOptionRows();
    return rows
      .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'vision' ? -1 : 1))
      .map(toLensOptionView);
  }

  /** The settings row, or the historic defaults when it is missing. */
  async settingsRow(): Promise<DeliverySettingsRow> {
    const { data, error } = await this.supabase.client
      .from('delivery_settings')
      .select('flat_fee_kes, free_over_kes, nairobi_same_day, pickup_in_store')
      .eq('id', true)
      .maybeSingle();
    if (error && !isMissingTable(error)) throw toHttpException(error);
    if (!data) {
      this.logger.warn(
        'delivery_settings row missing — using defaults (is migration 0058 applied?)',
      );
      return DEFAULT_DELIVERY_SETTINGS;
    }
    return data as DeliverySettingsRow;
  }

  async getDeliverySettings(): Promise<DeliverySettingsView> {
    return toDeliverySettingsView(await this.settingsRow());
  }

  /** Whether a prescription belongs to a customer (`customers.id`). */
  async customerOwnsPrescription(customerId: string, prescriptionId: string): Promise<boolean> {
    const { data, error } = await this.supabase.client
      .from('prescriptions')
      .select('id')
      .eq('id', prescriptionId)
      .eq('customer_id', customerId)
      .maybeSingle();
    if (error) throw toHttpException(error);
    return Boolean(data);
  }

  // ─── Admin writes (audit-logged) ─────────────────────────────────────────

  async createOption(dto: CreateLensOptionDto, actor: AuthUser): Promise<LensOptionView> {
    const { data, error } = await this.supabase.client
      .from('lens_options')
      .insert({
        code: dto.code,
        kind: dto.kind,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        price_kes: dto.priceKes,
        requires_prescription: dto.requiresPrescription ?? false,
        sort: dto.sort ?? 0,
        active: dto.active ?? true,
      })
      .select(OPTION_COLUMNS)
      .single();
    if (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException({
          code: 'LENS_OPTION_CODE_TAKEN',
          message: `A lens option with code "${dto.code}" already exists.`,
        });
      }
      throw toHttpException(error);
    }
    const view = toLensOptionView(data as LensOptionRow);
    await this.auditLog.record({
      actor,
      action: 'lens_options.create',
      resourceType: 'lens_options',
      resourceId: view.id,
      after: view,
    });
    return view;
  }

  async updateOption(
    id: string,
    dto: UpdateLensOptionDto,
    actor: AuthUser,
  ): Promise<LensOptionView> {
    const before = await this.findOption(id);
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (dto.name !== undefined) patch.name = dto.name.trim();
    if (dto.description !== undefined) patch.description = dto.description?.trim() || null;
    if (dto.priceKes !== undefined) patch.price_kes = dto.priceKes;
    if (dto.requiresPrescription !== undefined)
      patch.requires_prescription = dto.requiresPrescription;
    if (dto.sort !== undefined) patch.sort = dto.sort;
    if (dto.active !== undefined) patch.active = dto.active;

    const { data, error } = await this.supabase.client
      .from('lens_options')
      .update(patch)
      .eq('id', id)
      .select(OPTION_COLUMNS)
      .single();
    if (error) throw toHttpException(error);
    const view = toLensOptionView(data as LensOptionRow);
    await this.auditLog.record({
      actor,
      action: 'lens_options.update',
      resourceType: 'lens_options',
      resourceId: id,
      before,
      after: view,
    });
    return view;
  }

  /**
   * Hard delete. Safe for history: orders keep a frozen snapshot
   * (`order_items.lens_selection`), not a foreign key. A cart still holding
   * the option is refused at checkout with a "choose again" message.
   * Deactivating (`active: false`) is the gentler alternative the admin UI
   * offers first.
   */
  async deleteOption(id: string, actor: AuthUser): Promise<{ id: string; deleted: true }> {
    const before = await this.findOption(id);
    const { error } = await this.supabase.client.from('lens_options').delete().eq('id', id);
    if (error) throw toHttpException(error);
    await this.auditLog.record({
      actor,
      action: 'lens_options.delete',
      resourceType: 'lens_options',
      resourceId: id,
      before,
    });
    return { id, deleted: true };
  }

  async updateDeliverySettings(
    dto: UpdateDeliverySettingsDto,
    actor: AuthUser,
  ): Promise<DeliverySettingsView> {
    const before = await this.getDeliverySettings();
    const { data, error } = await this.supabase.client
      .from('delivery_settings')
      .upsert(
        {
          id: true,
          flat_fee_kes: dto.flatFeeKes,
          free_over_kes: dto.freeOverKes ?? null,
          nairobi_same_day: dto.nairobiSameDay,
          pickup_in_store: dto.pickupInStore,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' },
      )
      .select('flat_fee_kes, free_over_kes, nairobi_same_day, pickup_in_store')
      .single();
    if (error) throw toHttpException(error);
    const after = toDeliverySettingsView(data as DeliverySettingsRow);
    await this.auditLog.record({
      actor,
      action: 'delivery_settings.update',
      resourceType: 'delivery_settings',
      before,
      after,
    });
    return after;
  }

  private async findOption(id: string): Promise<LensOptionView> {
    const { data, error } = await this.supabase.client
      .from('lens_options')
      .select(OPTION_COLUMNS)
      .eq('id', id)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException(`Lens option "${id}" not found`);
    return toLensOptionView(data as LensOptionRow);
  }
}
