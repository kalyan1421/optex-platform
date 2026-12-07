import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { paginated, pageRange, resolveSort, type Paginated } from '../../common/pagination';
import { sanitizeSearchTerm } from '../../common/search-term';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { EmailService } from '../notifications/email.service';
import type {
  LowStockItemView,
  LowStockQueryDto,
  LowStockSettingsDto,
  LowStockSettingsView,
  SetReorderPointDto,
} from './dto/low-stock.dto';
import { buildAlertDigests, parseDefaultReorderPoint, type LowStockRow } from './stock-threshold';

const VIEW = 'inventory_low_stock';
const VIEW_COLUMNS =
  'product_id, branch_id, stock, product_name, sku, branch_name, reorder_point, reorder_point_source, is_low, shortfall';
const SETTING_DEFAULT = 'inventory.default_reorder_point';
const SETTING_ALERT = 'inventory.low_stock_daily_alert';
/** Rows read for one daily alert; anything past this is summarised as "and N more". */
const ALERT_ROW_CAP = 2000;

export const BRANCH_SCOPED_SETTING = 'BRANCH_SCOPED_SETTING';

interface ViewRow extends LowStockRow {
  reorder_point_source: 'branch' | 'product' | 'default';
  is_low: boolean;
  shortfall: number;
}

/**
 * Low-stock alerts (wave 3, admin-ops): reads the `inventory_low_stock` view
 * (migration 0073), sets reorder points, and sends the optional daily email.
 * Branch-scoped callers (`user.branchId`) see and edit only their branch,
 * from the JWT, never from the query.
 */
@Injectable()
export class LowStockService {
  private readonly logger = new Logger(LowStockService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
    private readonly email: EmailService,
  ) {}

  private get db() {
    return this.supabase.client;
  }

  async list(query: LowStockQueryDto, user: AuthUser): Promise<Paginated<LowStockItemView>> {
    const { page, pageSize, from, to } = pageRange(query.page, query.pageSize);
    const sort = resolveSort(
      query.sort,
      {
        shortfall: 'shortfall',
        stock: 'stock',
        product_name: 'product_name',
        branch_name: 'branch_name',
      },
      'shortfall',
      query.sortDir,
      query.sort === 'product_name' || query.sort === 'branch_name' || query.sort === 'stock'
        ? 'asc'
        : 'desc',
    );

    let q = this.db
      .from(VIEW)
      .select(VIEW_COLUMNS, { count: 'exact' })
      .order(sort.column, { ascending: sort.ascending })
      .order('product_name', { ascending: true })
      .order('branch_name', { ascending: true });
    if (!query.includeAll) q = q.eq('is_low', true);
    const branch = user.branchId ?? query.branchId;
    if (branch) q = q.eq('branch_id', branch);

    const term = sanitizeSearchTerm(query.search);
    if (query.search?.trim() && !term) return paginated([], page, pageSize, 0);
    if (term) q = q.or(`product_name.ilike.*${term}*,sku.ilike.*${term}*`);

    const { data, error, count } = await q.range(from, to);
    if (error) throw toHttpException(error);
    return paginated(((data ?? []) as ViewRow[]).map(toView), page, pageSize, count);
  }

  /** Low rows the caller can see — the sidebar / dashboard badge. */
  async count(user: AuthUser): Promise<{ count: number }> {
    let q = this.db
      .from(VIEW)
      .select('product_id', { count: 'exact', head: true })
      .eq('is_low', true);
    if (user.branchId) q = q.eq('branch_id', user.branchId);
    const { error, count } = await q;
    if (error) throw toHttpException(error);
    return { count: count ?? 0 };
  }

  async setReorderPoint(dto: SetReorderPointDto, user: AuthUser): Promise<LowStockItemView[]> {
    const branchId = dto.branchId ?? null;
    if (user.branchId && branchId !== user.branchId) {
      // A branch manager sets their own branch's override, never the product
      // default that every branch inherits.
      throw new ForbiddenException({
        code: BRANCH_SCOPED_SETTING,
        message: 'Branch staff can only set the reorder point for their own branch.',
      });
    }

    if (branchId) {
      const { data, error } = await this.db
        .from('inventory')
        .update({ reorder_point: dto.reorderPoint })
        .eq('product_id', dto.productId)
        .eq('branch_id', branchId)
        .select('product_id');
      if (error) throw toHttpException(error);
      if (!data || data.length === 0) throw new NotFoundException('Stock row not found');
    } else {
      const { data, error } = await this.db
        .from('products')
        .update({ reorder_point: dto.reorderPoint })
        .eq('id', dto.productId)
        .select('id');
      if (error) throw toHttpException(error);
      if (!data || data.length === 0) throw new NotFoundException('Product not found');
    }

    await this.auditLog.record({
      actor: user,
      action: 'inventory.reorder_point_set',
      resourceType: branchId ? 'inventory' : 'products',
      resourceId: dto.productId,
      metadata: { productId: dto.productId, branchId, reorderPoint: dto.reorderPoint },
    });

    let q = this.db.from(VIEW).select(VIEW_COLUMNS).eq('product_id', dto.productId);
    if (user.branchId) q = q.eq('branch_id', user.branchId);
    const { data, error } = await q.order('branch_name');
    if (error) throw toHttpException(error);
    return ((data ?? []) as ViewRow[]).map(toView);
  }

  async getSettings(): Promise<LowStockSettingsView> {
    const { data, error } = await this.db
      .from('app_settings')
      .select('key, value')
      .in('key', [SETTING_DEFAULT, SETTING_ALERT]);
    if (error) throw toHttpException(error);
    const map = new Map(
      ((data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, r.value]),
    );
    return {
      defaultReorderPoint: parseDefaultReorderPoint(map.get(SETTING_DEFAULT)),
      dailyAlert: map.get(SETTING_ALERT) === true,
    };
  }

  async updateSettings(dto: LowStockSettingsDto, user: AuthUser): Promise<LowStockSettingsView> {
    if (user.branchId) {
      throw new ForbiddenException({
        code: BRANCH_SCOPED_SETTING,
        message: 'Only head-office staff can change the global low-stock settings.',
      });
    }
    const before = await this.getSettings();
    const now = new Date().toISOString();
    const rows: {
      key: string;
      value: unknown;
      description: string;
      updated_at: string;
      updated_by: string;
    }[] = [];
    if (dto.defaultReorderPoint !== undefined) {
      rows.push({
        key: SETTING_DEFAULT,
        value: dto.defaultReorderPoint,
        description:
          'Low-stock threshold used when neither the branch stock row nor the product sets one.',
        updated_at: now,
        updated_by: user.id,
      });
    }
    if (dto.dailyAlert !== undefined) {
      rows.push({
        key: SETTING_ALERT,
        value: dto.dailyAlert,
        description:
          'When true, a daily email lists low-stock rows to inventory managers (all branches) and branch managers (own branch).',
        updated_at: now,
        updated_by: user.id,
      });
    }
    if (rows.length) {
      const { error } = await this.db.from('app_settings').upsert(rows, { onConflict: 'key' });
      if (error) throw toHttpException(error);
    }
    const after = await this.getSettings();
    await this.auditLog.record({
      actor: user,
      action: 'inventory.low_stock_settings_update',
      resourceType: 'app_settings',
      before,
      after,
    });
    return after;
  }

  /**
   * The daily alert. Recipients are active staff whose role holds
   * `inventory.reorder` (migration 0073): unscoped roles get every branch,
   * branch-scoped roles their own. Returns how many emails were sent.
   * Public for the cron job and tests; never throws.
   */
  async sendDailyAlert(today: string = new Date().toISOString().slice(0, 10)): Promise<number> {
    try {
      const settings = await this.getSettings();
      if (!settings.dailyAlert) return 0;

      const { data: rows, error } = await this.db
        .from(VIEW)
        .select(VIEW_COLUMNS)
        .eq('is_low', true)
        .order('branch_name')
        .order('shortfall', { ascending: false })
        .limit(ALERT_ROW_CAP);
      if (error) throw error;
      if (!rows || rows.length === 0) return 0;

      const { data: roles, error: roleError } = await this.db
        .from('role_permissions')
        .select('role_id')
        .eq('permission_id', 'inventory.reorder');
      if (roleError) throw roleError;
      const roleIds = ((roles ?? []) as { role_id: string }[]).map((r) => r.role_id);
      if (roleIds.length === 0) return 0;

      const { data: staff, error: staffError } = await this.db
        .from('staff_users')
        .select('email, branch_id, role:roles(is_branch_scoped)')
        .in('role_id', roleIds)
        .is('deactivated_at', null);
      if (staffError) throw staffError;

      type StaffRow = {
        email: string;
        branch_id: string | null;
        role: { is_branch_scoped: boolean } | { is_branch_scoped: boolean }[] | null;
      };
      const recipients = ((staff ?? []) as StaffRow[]).flatMap((s) => {
        const role = Array.isArray(s.role) ? s.role[0] : s.role;
        const scoped = role?.is_branch_scoped ?? false;
        // A branch-scoped account with no branch assigned sees nothing.
        if (scoped && !s.branch_id) return [];
        return [{ email: s.email, branchId: scoped ? s.branch_id : null }];
      });

      const digests = buildAlertDigests(rows as ViewRow[], recipients);
      let sent = 0;
      for (const d of digests) {
        const lines = d.rows
          .slice(0, 200)
          .map(
            (r) =>
              `${r.branch_name} — ${r.product_name} (${r.sku}): ${r.stock} left, reorder at ${r.reorder_point}`,
          );
        if (d.rows.length > 200) lines.push(`…and ${d.rows.length - 200} more in the admin panel.`);
        const result = await this.email.sendEmail({
          to: d.email,
          subject: `Optex low stock: ${d.rows.length} item${d.rows.length === 1 ? '' : 's'} at or below reorder point`,
          text: `Low stock as of ${today}:\n\n${lines.join('\n')}\n\nSee Inventory → Low stock in the admin panel.`,
          dedupeKey: `low-stock:${today}:${d.email}`,
        });
        if (result.ok) sent += 1;
      }
      return sent;
    } catch (err) {
      this.logger.error(`Low-stock alert failed: ${(err as Error).message}`);
      return 0;
    }
  }
}

function toView(r: ViewRow): LowStockItemView {
  return {
    productId: r.product_id,
    productName: r.product_name,
    sku: r.sku,
    branchId: r.branch_id,
    branchName: r.branch_name,
    stock: r.stock,
    reorderPoint: r.reorder_point,
    reorderPointSource: r.reorder_point_source,
    shortfall: r.shortfall,
    isLow: r.is_low,
  };
}
