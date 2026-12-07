import { Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { EmailService } from '../notifications/email.service';
import { addDays, nairobiMidnightIso } from '../reports/report-math';
import {
  buildBranchRows,
  buildProductRows,
  type BranchRevenueDbRow,
  type ProductSalesDbRow,
} from '../reports/report-rows';
import { buildDigest, lastWeekRange } from './digest';

export const SETTING_WEEKLY_DIGEST = 'reports.weekly_digest_enabled';
const RPC_PAGE = 1000;
const ROW_CAP = 10000;

export interface DigestSettingsView {
  weeklyDigestEnabled: boolean;
}

/**
 * Weekly report digest (wave 4, migration 0094). Monday 07:00 Nairobi, last
 * Monday–Sunday. Recipients: active staff whose role holds `reports.read`.
 * Unscoped roles get company figures; branch-scoped roles (Branch Manager)
 * get their own branch only, exactly like the Reports pages.
 */
@Injectable()
export class ReportDigestService {
  private readonly logger = new Logger(ReportDigestService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
    private readonly email: EmailService,
  ) {}

  private get db() {
    return this.supabase.client;
  }

  async getSettings(): Promise<DigestSettingsView> {
    const { data, error } = await this.db
      .from('app_settings')
      .select('value')
      .eq('key', SETTING_WEEKLY_DIGEST)
      .maybeSingle();
    if (error) throw toHttpException(error);
    return { weeklyDigestEnabled: data?.value === true };
  }

  async updateSettings(enabled: boolean, actor: AuthUser): Promise<DigestSettingsView> {
    const before = await this.getSettings();
    const { error } = await this.db.from('app_settings').upsert(
      {
        key: SETTING_WEEKLY_DIGEST,
        value: enabled,
        description:
          'When true, a weekly report digest is emailed on Monday 07:00 Nairobi to staff whose role holds reports.read.',
        updated_at: new Date().toISOString(),
        updated_by: actor.id,
      },
      { onConflict: 'key' },
    );
    if (error) throw toHttpException(error);
    const after = await this.getSettings();
    await this.auditLog.record({
      actor,
      action: 'reports.digest_settings_update',
      resourceType: 'app_settings',
      resourceId: undefined,
      before,
      after,
    });
    return after;
  }

  /** The cron entry point. Returns emails sent; never throws. */
  async sendWeeklyDigest(now: Date = new Date(), force = false): Promise<number> {
    try {
      if (!force && !(await this.getSettings()).weeklyDigestEnabled) return 0;
      const recipients = await this.recipients();
      if (recipients.length === 0) return 0;

      const period = lastWeekRange(now);
      const fromIso = nairobiMidnightIso(period.from);
      const toIso = nairobiMidnightIso(addDays(period.to, 1));
      const days = 7;

      const branchDb = await this.rpcAll<BranchRevenueDbRow>('report_branch_revenue', {
        p_from: fromIso,
        p_to: toIso,
        p_conversion_days: 30,
      });
      const branchRows = buildBranchRows(branchDb, []);
      const branchNames = new Map(
        branchRows.filter((r) => r.branchId).map((r) => [r.branchId as string, r.branchName]),
      );

      // One digest per scope (company, or one per branch), shared by its recipients.
      const scopes = [...new Set(recipients.map((r) => r.branchId ?? ''))];
      let sent = 0;
      for (const scopeKey of scopes) {
        const branchId = scopeKey || null;
        const productDb = await this.rpcAll<ProductSalesDbRow>('report_product_sales', {
          p_from: fromIso,
          p_to: toIso,
          p_branch_id: branchId,
        });
        const digest = buildDigest({
          period,
          scope: branchId
            ? { branchId, branchName: branchNames.get(branchId) ?? 'Your branch' }
            : null,
          branchRows,
          productRows: buildProductRows(productDb, 'product', days),
          lowStockCount: await this.lowStockCount(branchId),
        });
        for (const r of recipients.filter((x) => (x.branchId ?? '') === scopeKey)) {
          const result = await this.email.sendEmail({
            to: r.email,
            subject: digest.subject,
            text: digest.text,
            dedupeKey: `weekly-digest:${period.from}:${r.email}`,
          });
          if (result.ok) sent += 1;
        }
      }
      return sent;
    } catch (err) {
      this.logger.error(`Weekly digest failed: ${(err as Error).message}`);
      return 0;
    }
  }

  private async recipients(): Promise<{ email: string; branchId: string | null }[]> {
    const { data: roles, error } = await this.db
      .from('role_permissions')
      .select('role_id')
      .eq('permission_id', 'reports.read');
    if (error) throw error;
    const roleIds = ((roles ?? []) as { role_id: string }[]).map((r) => r.role_id);
    if (roleIds.length === 0) return [];

    const { data: staff, error: staffError } = await this.db
      .from('staff_users')
      .select('email, branch_id, role:roles(is_branch_scoped)')
      .in('role_id', roleIds)
      .is('deactivated_at', null);
    if (staffError) throw staffError;
    type Row = {
      email: string | null;
      branch_id: string | null;
      role: { is_branch_scoped: boolean } | { is_branch_scoped: boolean }[] | null;
    };
    return ((staff ?? []) as Row[]).flatMap((s) => {
      if (!s.email) return [];
      const role = Array.isArray(s.role) ? s.role[0] : s.role;
      const scoped = role?.is_branch_scoped ?? false;
      if (scoped && !s.branch_id) return [];
      return [{ email: s.email, branchId: scoped ? s.branch_id : null }];
    });
  }

  private async lowStockCount(branchId: string | null): Promise<number> {
    let q = this.db
      .from('inventory_low_stock')
      .select('product_id', { count: 'exact', head: true })
      .eq('is_low', true);
    if (branchId) q = q.eq('branch_id', branchId);
    const { count, error } = await q;
    if (error) {
      this.logger.warn(`Low-stock count unavailable for digest: ${error.message}`);
      return 0;
    }
    return count ?? 0;
  }

  private async rpcAll<T>(fn: string, args: Record<string, unknown>): Promise<T[]> {
    const out: T[] = [];
    for (let offset = 0; offset < ROW_CAP; offset += RPC_PAGE) {
      const { data, error } = await this.db.rpc(fn, args).range(offset, offset + RPC_PAGE - 1);
      if (error) throw error;
      const batch = (data ?? []) as T[];
      out.push(...batch);
      if (batch.length < RPC_PAGE) break;
    }
    return out;
  }
}
