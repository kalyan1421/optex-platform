import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import type {
  CreatePurchaseOrderDto,
  ListPurchaseOrdersQueryDto,
  PurchaseOrderLineDto,
  PurchaseOrderView,
  UpdatePurchaseOrderDto,
} from './dto/purchase-order.dto';
import { canPerform, nextStatus, poExpectedTotal, type PoStatus } from './purchase-order-state';

const HEADER =
  'id, po_number, supplier_id, branch_id, status, expected_at, notes, cancel_reason, created_at, sent_at, received_at, cancelled_at, supplier:suppliers(name), branch:branches(name)';

type Embed<T> = T | T[] | null;
const one = <T>(e: Embed<T>): T | null => (Array.isArray(e) ? (e[0] ?? null) : e);

interface HeaderRow {
  id: string;
  po_number: string;
  supplier_id: string;
  branch_id: string | null;
  status: PoStatus;
  expected_at: string | null;
  notes: string | null;
  cancel_reason: string | null;
  created_at: string;
  sent_at: string | null;
  received_at: string | null;
  cancelled_at: string | null;
  supplier: Embed<{ name: string }>;
  branch: Embed<{ name: string }>;
}

interface LineRow {
  id: string;
  purchase_order_id: string;
  product_id: string;
  quantity_ordered: number;
  quantity_received: number;
  expected_unit_cost_kes: number | string;
  product: Embed<{ name: string; sku: string }>;
}

/** Stable code when a PO action is not allowed in its current state. */
export const PO_STATE_CONFLICT = 'PO_INVALID_STATE';

/**
 * Purchase orders (wave 4, migration 0093). Staff create and edit drafts,
 * send them, and cancel them. Received quantities and the two receipt states
 * are written only by the database when a linked GRN is posted (trigger
 * `apply_grn_to_purchase_order`), never here. Permission: `inventory.receive`.
 */
@Injectable()
export class PurchaseOrdersService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  private get db() {
    return this.supabase.client;
  }

  async list(query: ListPurchaseOrdersQueryDto): Promise<PurchaseOrderView[]> {
    let q = this.db
      .from('purchase_orders')
      .select(HEADER)
      .order('created_at', { ascending: false });
    if (query.status) q = q.eq('status', query.status);
    if (query.supplierId) q = q.eq('supplier_id', query.supplierId);
    const { data, error } = await q.limit(500);
    if (error) throw toHttpException(error);
    const headers = (data ?? []) as unknown as HeaderRow[];
    return this.hydrate(headers);
  }

  async get(id: string): Promise<PurchaseOrderView> {
    const header = await this.loadHeader(id);
    const [view] = await this.hydrate([header]);
    return view;
  }

  async create(dto: CreatePurchaseOrderDto, actor: AuthUser): Promise<PurchaseOrderView> {
    const { data, error } = await this.db
      .from('purchase_orders')
      .insert({
        supplier_id: dto.supplierId,
        branch_id: dto.branchId ?? null,
        expected_at: dto.expectedAt ?? null,
        notes: dto.notes?.trim() || null,
        created_by: actor.id,
      })
      .select('id')
      .single();
    if (error) throw toHttpException(error);
    const id = (data as { id: string }).id;

    const { error: linesError } = await this.db
      .from('purchase_order_items')
      .insert(this.lineRows(id, dto.lines));
    if (linesError) {
      // Compensating delete, the same pattern grn.service.ts uses.
      await this.db.from('purchase_orders').delete().eq('id', id);
      throw toHttpException(linesError);
    }

    const created = await this.get(id);
    await this.auditLog.record({
      actor,
      action: 'purchase_order.create',
      resourceType: 'purchase_orders',
      resourceId: id,
      after: created,
    });
    return created;
  }

  async update(
    id: string,
    dto: UpdatePurchaseOrderDto,
    actor: AuthUser,
  ): Promise<PurchaseOrderView> {
    const before = await this.get(id);
    this.assertAllowed(before.status, 'edit');

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (dto.supplierId !== undefined) patch.supplier_id = dto.supplierId;
    if (dto.branchId !== undefined) patch.branch_id = dto.branchId;
    if (dto.expectedAt !== undefined) patch.expected_at = dto.expectedAt;
    if (dto.notes !== undefined) patch.notes = dto.notes.trim() || null;

    // Conditional on still being a draft, so a concurrent send wins cleanly.
    const { data, error } = await this.db
      .from('purchase_orders')
      .update(patch)
      .eq('id', id)
      .eq('status', 'draft')
      .select('id');
    if (error) throw toHttpException(error);
    if (!data?.length) this.stateConflict('edit');

    if (dto.lines) {
      const { error: delError } = await this.db
        .from('purchase_order_items')
        .delete()
        .eq('purchase_order_id', id);
      if (delError) throw toHttpException(delError);
      const { error: insError } = await this.db
        .from('purchase_order_items')
        .insert(this.lineRows(id, dto.lines));
      if (insError) throw toHttpException(insError);
    }

    const after = await this.get(id);
    await this.auditLog.record({
      actor,
      action: 'purchase_order.update',
      resourceType: 'purchase_orders',
      resourceId: id,
      before,
      after,
    });
    return after;
  }

  async send(id: string, actor: AuthUser): Promise<PurchaseOrderView> {
    return this.transition(id, 'send', actor);
  }

  async cancel(
    id: string,
    reason: string | undefined,
    actor: AuthUser,
  ): Promise<PurchaseOrderView> {
    return this.transition(id, 'cancel', actor, reason);
  }

  /**
   * GRN link check: the PO must exist and be out with the supplier.
   * Returns its supplier so the GRN can be pinned to it.
   */
  async assertReceivable(id: string): Promise<{ supplierId: string }> {
    const header = await this.loadHeader(id);
    if (!canPerform(header.status, 'receive')) {
      throw new ConflictException({
        code: PO_STATE_CONFLICT,
        message: `Purchase order ${header.po_number} is ${header.status.replace(/_/g, ' ')}; only a sent or partially received PO can be received against.`,
      });
    }
    return { supplierId: header.supplier_id };
  }

  private async transition(
    id: string,
    action: 'send' | 'cancel',
    actor: AuthUser,
    reason?: string,
  ): Promise<PurchaseOrderView> {
    const header = await this.loadHeader(id);
    const target = nextStatus(header.status, action);
    if (!target) this.stateConflict(action, header.status);

    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { status: target, updated_at: now };
    if (action === 'send') patch.sent_at = now;
    if (action === 'cancel') {
      patch.cancelled_at = now;
      patch.cancel_reason = reason?.trim() || null;
    }
    // Conditional on the status we read: a GRN posted in between moves the PO
    // and this update then matches nothing.
    const { data, error } = await this.db
      .from('purchase_orders')
      .update(patch)
      .eq('id', id)
      .eq('status', header.status)
      .select('id');
    if (error) throw toHttpException(error);
    if (!data?.length) this.stateConflict(action);

    const after = await this.get(id);
    await this.auditLog.record({
      actor,
      action: `purchase_order.${action}`,
      resourceType: 'purchase_orders',
      resourceId: id,
      before: { status: header.status },
      after: { status: after.status },
      metadata: { poNumber: header.po_number, reason: reason ?? null },
    });
    return after;
  }

  private stateConflict(action: string, status?: PoStatus): never {
    throw new ConflictException({
      code: PO_STATE_CONFLICT,
      message: status
        ? `Cannot ${action} a purchase order that is ${status.replace(/_/g, ' ')}.`
        : 'The purchase order changed meanwhile; reload and try again.',
    });
  }

  private assertAllowed(status: PoStatus, action: 'edit'): void {
    if (!canPerform(status, action)) {
      throw new ConflictException({
        code: PO_STATE_CONFLICT,
        message: 'Only a draft purchase order can be edited.',
      });
    }
  }

  private lineRows(poId: string, lines: PurchaseOrderLineDto[]) {
    return lines.map((l) => ({
      purchase_order_id: poId,
      product_id: l.productId,
      quantity_ordered: l.quantity,
      expected_unit_cost_kes: l.expectedUnitCostKes,
    }));
  }

  private async loadHeader(id: string): Promise<HeaderRow> {
    const { data, error } = await this.db
      .from('purchase_orders')
      .select(HEADER)
      .eq('id', id)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Purchase order not found.');
    return data as unknown as HeaderRow;
  }

  private async hydrate(headers: HeaderRow[]): Promise<PurchaseOrderView[]> {
    if (headers.length === 0) return [];
    const ids = headers.map((h) => h.id);
    const [lines, grns] = await Promise.all([
      this.db
        .from('purchase_order_items')
        .select(
          'id, purchase_order_id, product_id, quantity_ordered, quantity_received, expected_unit_cost_kes, created_at, product:products(name, sku)',
        )
        .in('purchase_order_id', ids)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true }),
      this.db
        .from('goods_received_notes')
        .select('id, grn_number, status, posted_at, purchase_order_id')
        .in('purchase_order_id', ids)
        .order('created_at', { ascending: true }),
    ]);
    if (lines.error) throw toHttpException(lines.error);
    if (grns.error) throw toHttpException(grns.error);

    const linesByPo = new Map<string, LineRow[]>();
    for (const l of (lines.data ?? []) as unknown as LineRow[]) {
      const list = linesByPo.get(l.purchase_order_id) ?? [];
      list.push(l);
      linesByPo.set(l.purchase_order_id, list);
    }
    type GrnRow = {
      id: string;
      grn_number: string;
      status: 'draft' | 'posted';
      posted_at: string | null;
      purchase_order_id: string;
    };
    const grnsByPo = new Map<string, GrnRow[]>();
    for (const g of (grns.data ?? []) as GrnRow[]) {
      const list = grnsByPo.get(g.purchase_order_id) ?? [];
      list.push(g);
      grnsByPo.set(g.purchase_order_id, list);
    }

    return headers.map((h) => {
      const poLines = (linesByPo.get(h.id) ?? []).map((l) => {
        const product = one(l.product);
        return {
          id: l.id,
          productId: l.product_id,
          productName: product?.name ?? null,
          productSku: product?.sku ?? null,
          quantityOrdered: l.quantity_ordered,
          quantityReceived: l.quantity_received,
          expectedUnitCostKes: Number(l.expected_unit_cost_kes),
        };
      });
      return {
        id: h.id,
        poNumber: h.po_number,
        supplierId: h.supplier_id,
        supplierName: one(h.supplier)?.name ?? null,
        branchId: h.branch_id,
        branchName: one(h.branch)?.name ?? null,
        status: h.status,
        expectedAt: h.expected_at,
        notes: h.notes,
        cancelReason: h.cancel_reason,
        createdAt: h.created_at,
        sentAt: h.sent_at,
        receivedAt: h.received_at,
        cancelledAt: h.cancelled_at,
        expectedTotalKes: poExpectedTotal(poLines),
        lines: poLines,
        grns: (grnsByPo.get(h.id) ?? []).map((g) => ({
          id: g.id,
          grnNumber: g.grn_number,
          status: g.status,
          postedAt: g.posted_at,
        })),
      };
    });
  }
}
