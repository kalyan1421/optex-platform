import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { paginated, pageRange, resolveSort, type Paginated } from '../../common/pagination';
import { sanitizeSearchTerm } from '../../common/search-term';
import {
  isUpstreamUnavailable,
  toHttpException,
  type SupabaseErrorLike,
} from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { ConsentsService } from '../consents/consents.service';
import { ManualPrescriptionDto } from './dto/manual-prescription.dto';
import { PrescriptionQueryDto } from './dto/prescription-query.dto';
import { UploadPrescriptionDto } from './dto/upload-prescription.dto';
import type { PrescriptionStatus } from './dto/update-prescription-status.dto';
import { manualPrescriptionProblems, manualPrescriptionRow } from './manual-prescription.rules';

/**
 * PRIVATE storage bucket for prescription scans (see migration 0003). Objects
 * are namespaced `<customer_id>/<filename>` and only ever exposed via
 * short-lived signed URLs.
 */
const PRESCRIPTIONS_BUCKET = 'prescriptions';

/** Seconds a download signed URL stays valid. */
const SIGNED_URL_TTL = 60;

/** Allowed upload MIME types (scan or photo of a paper prescription). */
const ALLOWED_MIME = new Set(['application/pdf', 'image/jpeg', 'image/jpg', 'image/png']);

/**
 * Max upload size: 10 MB — a sane ceiling for a scan/photo.
 *
 * Exported so `PrescriptionsController` can hand the same number to multer.
 * The check below is the second line of defence: without a multer `limits`,
 * the whole body is buffered into memory before this runs, so a 300 MB POST
 * was accepted, held in the heap, and only then rejected here (measured).
 */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/**
 * Collapses the interchangeable spellings of the allowed types so a declared
 * `image/jpg` compares equal to the sniffed `image/jpeg`.
 */
function normalizeMime(mime: string): string {
  return mime === 'image/jpg' ? 'image/jpeg' : mime;
}

/**
 * Identifies a file from its leading bytes, returning the canonical MIME type
 * or `null` if it is not one of the three we accept (F-26).
 *
 * Deliberately hand-rolled rather than pulling in `file-type`: three signatures,
 * all short, all stable since the 1990s, and the dependency would be the only
 * ESM-only package in a CommonJS build.
 */
function detectFileType(buffer: Buffer): 'application/pdf' | 'image/jpeg' | 'image/png' | null {
  if (buffer.length < 8) return null;

  // %PDF
  if (buffer.subarray(0, 4).toString('latin1') === '%PDF') return 'application/pdf';

  // JPEG: SOI marker FF D8, and every JPEG ends FF D9 — the start alone is
  // enough to identify, and truncation is the storage layer's problem.
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return 'image/jpeg';

  // PNG: \x89PNG\r\n\x1a\n
  const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buffer.subarray(0, 8).equals(PNG_MAGIC)) return 'image/png';

  return null;
}

/** Columns selected for a prescription row returned to clients. */
const PRESCRIPTION_COLUMNS =
  'id, customer_id, order_id, file_url, source, sphere_od, sphere_os, cyl_od, cyl_os, axis_od, axis_os, add_od, add_os, pd, pd_od, pd_os, status, processed_at, created_at';

/**
 * The customer-supplied sources: a photo/scan (`upload`) or values typed in the
 * app (`manual`, 0108). Both are the customer's own and both go through the
 * pending→processed review queue. Optometrist-issued prescriptions
 * (`consultation`, 0066) are served by `/prescriptions/issued` instead.
 */
export const CUSTOMER_SOURCES = ['upload', 'manual'] as const;

/**
 * A signed, optometrist-issued prescription (0066) is immutable: a database
 * trigger refuses any change to it. Checked here first so the admin's status
 * PATCH answers a clean 409 `PRESCRIPTION_LOCKED` instead of the trigger
 * surfacing as a 500.
 */
export function assertPrescriptionMutable(row: {
  source?: string | null;
  signed_at?: string | null;
}): void {
  if (row.source === 'consultation' && row.signed_at) {
    throw new ConflictException({
      code: 'PRESCRIPTION_LOCKED',
      message:
        'This prescription was issued and signed by an optometrist and cannot be changed. Amend the consultation to issue a new one.',
    });
  }
}

/**
 * Shape of an uploaded multipart file (subset of Express.Multer.File). Declared
 * locally so this module does not depend on global Multer types.
 */
export interface UploadedFileLike {
  originalname: string;
  buffer: Buffer;
  mimetype: string;
  size: number;
}

/** A prescription row as returned by Supabase. */
export interface PrescriptionRow {
  id: string;
  customer_id: string | null;
  order_id: string | null;
  file_url: string | null;
  /** `upload` | `manual` | `consultation` (0066, 0108). */
  source: string;
  sphere_od: number | null;
  sphere_os: number | null;
  cyl_od: number | null;
  cyl_os: number | null;
  axis_od: number | null;
  axis_os: number | null;
  add_od: number | null;
  add_os: number | null;
  pd: number | null;
  pd_od: number | null;
  pd_os: number | null;
  status: string;
  processed_at: string | null;
  created_at: string;
}

export interface AdminPrescriptionCustomer {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
}

/** One page of the admin prescription list, plus per-status totals. */
export interface AdminPrescriptionPage
  extends Paginated<PrescriptionRow & { customer: AdminPrescriptionCustomer | null }> {
  summary: { pending: number; processed: number };
}

/**
 * Prescriptions logic. HEALTH data — strict per-customer isolation enforced in
 * code (the service-role client bypasses RLS). The storage object path stores
 * the bucket-relative key (`<customer_id>/<file>`); `file_url` holds that same
 * path so downloads can re-sign it on demand. Never store a long-lived URL.
 */
@Injectable()
export class PrescriptionsService {
  private readonly logger = new Logger(PrescriptionsService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
    @Optional() private readonly consents?: ConsentsService,
  ) {}

  // ── Customer-facing ───────────────────────────────────────────────────────

  /**
   * Uploads a prescription file to the private bucket under the caller's
   * `customers.id` folder and inserts a `prescriptions` row referencing it.
   *
   * With a `requestId` the prescription is stored once however often it is
   * sent: a repeat answers with the row the first one made (0110).
   */
  async upload(
    user: AuthUser,
    file: UploadedFileLike | undefined,
    dto: UploadPrescriptionDto,
    requestId?: string,
  ): Promise<PrescriptionRow> {
    if (!file?.buffer) {
      throw new BadRequestException('No file provided');
    }
    if (!ALLOWED_MIME.has(file.mimetype)) {
      throw new BadRequestException('Unsupported file type. Allowed: PDF, JPG, PNG');
    }
    if (file.size > MAX_FILE_BYTES) {
      throw new BadRequestException('File too large (max 10 MB)');
    }

    // F-26 FIX: the check above reads the multipart Content-Type header, which
    // the client writes and can say anything. Sniffing the leading bytes makes
    // the declared type an assertion we verify rather than trust.
    //
    // The real exposure was always modest — the allowlist excludes SVG, storage
    // is a private bucket, and downloads are ownership-checked signed URLs on a
    // separate origin — but these are health records, and "we stored whatever
    // they sent and labelled it a PNG" is not a defensible position for them.
    const detected = detectFileType(file.buffer);
    if (!detected) {
      throw new BadRequestException(
        'That file does not look like a PDF, JPG or PNG. Please upload a scan or photo of your prescription.',
      );
    }
    if (detected !== normalizeMime(file.mimetype)) {
      throw new BadRequestException(
        `File contents do not match the declared type (${file.mimetype}). Please re-upload the original file.`,
      );
    }

    // Health-data consent (R5 follow-ups); a no-op unless HEALTH_CONSENT_REQUIRED=true.
    await this.consents?.assertHealthConsent(user);

    const customerId = await this.resolveOrCreateCustomerId(user);

    if (requestId) {
      const stored = await this.findStored(customerId, 'request_id', requestId);
      if (stored) return stored;
    }

    // The order a prescription is attached to must be the caller's own. Checked
    // before anything is stored, so a refused request leaves no object behind.
    // 404 rather than 403: the answer must not confirm that someone else's
    // order exists.
    if (dto.order_id !== undefined) {
      await this.assertOwnOrder(customerId, dto.order_id);
    }

    // The random part keeps two copies of one request, arriving in the same
    // millisecond, from fighting over one path: the loser would be refused.
    const unique = `${Date.now()}-${randomUUID().slice(0, 8)}`;
    const objectPath = `${customerId}/${unique}-${this.sanitizeName(file.originalname)}`;

    const { error: uploadError } = await this.supabase.client.storage
      .from(PRESCRIPTIONS_BUCKET)
      .upload(objectPath, file.buffer, {
        // The SNIFFED type, not the declared one — so what we serve back on
        // download is what the bytes actually are.
        contentType: detected,
        upsert: false,
      });

    if (uploadError) {
      throw toHttpException(uploadError);
    }

    const insert: Record<string, unknown> = {
      customer_id: customerId,
      file_url: objectPath,
      status: 'pending',
    };
    if (requestId) insert.request_id = requestId;
    if (dto.order_id !== undefined) insert.order_id = dto.order_id;
    if (dto.sphere_od !== undefined) insert.sphere_od = dto.sphere_od;
    if (dto.sphere_os !== undefined) insert.sphere_os = dto.sphere_os;
    if (dto.cyl_od !== undefined) insert.cyl_od = dto.cyl_od;
    if (dto.cyl_os !== undefined) insert.cyl_os = dto.cyl_os;
    if (dto.axis_od !== undefined) insert.axis_od = dto.axis_od;
    if (dto.axis_os !== undefined) insert.axis_os = dto.axis_os;
    if (dto.pd !== undefined) insert.pd = dto.pd;

    const { data, error } = await this.supabase.client
      .from('prescriptions')
      .insert(insert)
      .select(PRESCRIPTION_COLUMNS)
      .single<PrescriptionRow>();

    if (data) return data;
    return this.afterFailedUpload(error, customerId, objectPath, requestId);
  }

  /**
   * The row was not confirmed. Answers with the one that exists after all, or
   * takes the file back out and throws.
   */
  private async afterFailedUpload(
    error: SupabaseErrorLike | null,
    customerId: string,
    objectPath: string,
    requestId: string | undefined,
  ): Promise<PrescriptionRow> {
    // No verdict from the database: the insert may have gone through with only
    // its answer lost. Removing the file then would leave a prescription whose
    // scan is gone, and a repeat of the request would be answered with it. If
    // that cannot be found out either, `findStored` throws and the file stays:
    // a file without a row is the smaller harm.
    if (!error || isUpstreamUnavailable(error)) {
      const mine = await this.findStored(customerId, 'file_url', objectPath);
      if (mine) return mine;
    }

    // Best-effort cleanup so we never orphan a stored object without a row.
    await this.supabase.client.storage.from(PRESCRIPTIONS_BUCKET).remove([objectPath]);

    const first = await this.storedFirst(error, customerId, requestId);
    if (first) return first;
    if (error) throw toHttpException(error);
    throw new InternalServerErrorException('Failed to save prescription');
  }

  /**
   * The row another copy of this request stored a moment earlier, when [error]
   * says the unique index on (customer, request id) turned this copy away.
   */
  private async storedFirst(
    error: SupabaseErrorLike | null,
    customerId: string,
    requestId: string | undefined,
  ): Promise<PrescriptionRow | null> {
    if (!requestId || error?.code !== '23505') return null;
    return this.findStored(customerId, 'request_id', requestId);
  }

  /** The caller's prescription with this request id or stored file, if any. */
  private async findStored(
    customerId: string,
    column: 'request_id' | 'file_url',
    value: string,
  ): Promise<PrescriptionRow | null> {
    const { data, error } = await this.supabase.client
      .from('prescriptions')
      .select(PRESCRIPTION_COLUMNS)
      .eq('customer_id', customerId)
      .eq(column, value)
      .maybeSingle<PrescriptionRow>();
    if (error) throw toHttpException(error);
    return data ?? null;
  }

  /**
   * Saves a prescription the customer typed in (0108): no file, `source`
   * `manual`, status `pending` so an optician checks it like an upload.
   *
   * Field ranges and steps are already enforced by `ManualPrescriptionDto`; the
   * cross-field rules (axis with cylinder, single vs per-eye PD) are checked
   * here and answered as one 400 listing every problem.
   *
   * With a `requestId` it is stored once, like an upload.
   */
  async createManual(
    user: AuthUser,
    dto: ManualPrescriptionDto,
    requestId?: string,
  ): Promise<PrescriptionRow> {
    const problems = manualPrescriptionProblems(dto);
    if (problems.length > 0) {
      throw new BadRequestException({
        code: 'PRESCRIPTION_INVALID',
        message: problems.join(' '),
        problems,
      });
    }

    // Health-data consent (R5 follow-ups); a no-op unless HEALTH_CONSENT_REQUIRED=true.
    await this.consents?.assertHealthConsent(user);

    const customerId = await this.resolveOrCreateCustomerId(user);

    const { data, error } = await this.supabase.client
      .from('prescriptions')
      .insert({
        ...manualPrescriptionRow(customerId, dto),
        ...(requestId ? { request_id: requestId } : {}),
      })
      .select(PRESCRIPTION_COLUMNS)
      .single<PrescriptionRow>();

    if (data) return data;
    const first = await this.storedFirst(error, customerId, requestId);
    if (first) return first;
    if (error) throw toHttpException(error);
    throw new InternalServerErrorException('Failed to save prescription');
  }

  /** Lists the caller's own prescriptions, newest first. */
  async listMine(user: AuthUser): Promise<PrescriptionRow[]> {
    const customerId = await this.resolveCustomerId(user);

    const { data, error } = await this.supabase.client
      .from('prescriptions')
      .select(PRESCRIPTION_COLUMNS)
      .eq('customer_id', customerId)
      // The customer's own: uploads and typed-in values (0108). Optometrist-
      // issued e-prescriptions (0066) share the table but are served, signed
      // and with their issuer, by `/prescriptions/issued`.
      .in('source', [...CUSTOMER_SOURCES])
      .order('created_at', { ascending: false })
      // F-14: was unbounded. Prescriptions accumulate one per customer visit
      // and never expire, so this grows forever; the admin filters instead.
      .limit(500);

    if (error) {
      throw new InternalServerErrorException('Failed to load prescriptions');
    }
    return (data ?? []) as PrescriptionRow[];
  }

  /**
   * Short-lived signed download URL for the caller's OWN prescription.
   * 404s if the prescription does not exist OR is not theirs (no info leak).
   */
  async downloadMine(user: AuthUser, id: string): Promise<{ url: string; expiresIn: number }> {
    const customerId = await this.resolveCustomerId(user);
    const row = await this.fetchById(id);

    if (!row || row.customer_id !== customerId) {
      throw new NotFoundException('Prescription not found');
    }

    return this.signFor(row);
  }

  // ── Admin-facing (super_admin) ──────────────────────────────────────────────

  /**
   * Admin list: paginated (wave 3 — the screen used to load everything and
   * filter client-side), searchable by customer name/email/phone, with the
   * customer embedded and per-status totals for the summary tiles.
   */
  async listAll(query: PrescriptionQueryDto): Promise<AdminPrescriptionPage> {
    const { page, pageSize, from, to } = pageRange(query.page, query.pageSize);
    const sort = resolveSort(
      query.sort,
      { created_at: 'created_at', processed_at: 'processed_at' },
      'created_at',
      query.sortDir,
    );

    let customerIds: string[] | null = null;
    const term = sanitizeSearchTerm(query.search);
    if (query.search?.trim()) {
      if (!term)
        return { ...paginated([], page, pageSize, 0), summary: { pending: 0, processed: 0 } };
      const clauses = [`full_name.ilike.*${term}*`, `email.ilike.*${term}*`];
      const digits = term.replace(/\D/g, '');
      if (digits.length >= 6) clauses.push(`phone.ilike.*${digits.slice(-9)}*`);
      const { data: customers, error: customerError } = await this.supabase.client
        .from('customers')
        .select('id')
        .or(clauses.join(','))
        .limit(200);
      if (customerError) throw toHttpException(customerError);
      customerIds = ((customers ?? []) as { id: string }[]).map((c) => c.id);
      if (customerIds.length === 0) {
        return { ...paginated([], page, pageSize, 0), summary: { pending: 0, processed: 0 } };
      }
    }

    // Shared filters (everything but status) — used by the page and the tiles.
    const scope = <
      T extends { eq: (c: string, v: string) => T; in: (c: string, v: string[]) => T },
    >(
      b: T,
    ): T => {
      // The review queue: uploads and typed-in values (0108). Issued
      // e-prescriptions (0066) are born processed and signed, so they do not
      // belong here.
      let out = b.in('source', [...CUSTOMER_SOURCES]);
      if (query.customerId) out = out.eq('customer_id', query.customerId);
      if (customerIds) out = out.in('customer_id', customerIds);
      return out;
    };

    let builder = scope(
      this.supabase.client
        .from('prescriptions')
        .select(`${PRESCRIPTION_COLUMNS}, customer:customers(id, full_name, email, phone)`, {
          count: 'exact',
        }),
    )
      .order(sort.column, { ascending: sort.ascending, nullsFirst: false })
      .order('id', { ascending: true });
    if (query.status) builder = builder.eq('status', query.status);

    const countFor = (status: PrescriptionStatus) =>
      scope(
        this.supabase.client.from('prescriptions').select('id', { count: 'exact', head: true }),
      ).eq('status', status);

    const [list, pending, processed] = await Promise.all([
      builder.range(from, to),
      countFor('pending'),
      countFor('processed'),
    ]);
    if (list.error) throw toHttpException(list.error);

    type Raw = PrescriptionRow & {
      customer: AdminPrescriptionCustomer | AdminPrescriptionCustomer[] | null;
    };
    const rows = ((list.data ?? []) as unknown as Raw[]).map((r) => ({
      ...r,
      customer: Array.isArray(r.customer) ? (r.customer[0] ?? null) : r.customer,
    }));
    return {
      ...paginated(rows, page, pageSize, list.count),
      summary: { pending: pending.count ?? 0, processed: processed.count ?? 0 },
    };
  }

  /** Short-lived signed download URL for any prescription (admin viewer). */
  /**
   * Audited on ACCESS, not just mutation — prescriptions are health data, and
   * who looked at a customer's prescription is itself the compliance-relevant
   * fact here (DPA 2019), not only whether one was changed.
   */
  async downloadAsAdmin(
    id: string,
    actorUser: AuthUser,
  ): Promise<{ url: string; expiresIn: number }> {
    const row = await this.fetchById(id);
    if (!row) {
      throw new NotFoundException('Prescription not found');
    }
    await this.auditLog.record({
      actor: actorUser,
      action: 'prescriptions.download',
      resourceType: 'prescriptions',
      resourceId: id,
    });
    return this.signFor(row);
  }

  /**
   * Sets a prescription's processing status (admin only).
   *
   * `processed_at` is derived here rather than accepted from the caller, so the
   * timestamp can never contradict the status: moving to `processed` stamps
   * it, moving back to `pending` clears it. Re-applying the same status is a
   * no-op that returns the current row rather than re-stamping the time.
   */
  async updateStatusAsAdmin(
    id: string,
    status: PrescriptionStatus,
    actorUser: AuthUser,
  ): Promise<PrescriptionRow> {
    const existing = await this.fetchById(id);
    if (!existing) {
      throw new NotFoundException('Prescription not found');
    }
    // Before the no-op shortcut too: a signed prescription answers the same
    // way whatever status is asked for.
    const { data: lock, error: lockError } = await this.supabase.client
      .from('prescriptions')
      .select('source, signed_at')
      .eq('id', id)
      .maybeSingle<{ source: string | null; signed_at: string | null }>();
    if (lockError) throw toHttpException(lockError);
    assertPrescriptionMutable(lock ?? {});
    if (existing.status === status) {
      return existing;
    }

    const { data, error } = await this.supabase.client
      .from('prescriptions')
      .update({
        status,
        processed_at: status === 'processed' ? new Date().toISOString() : null,
      })
      .eq('id', id)
      .select(PRESCRIPTION_COLUMNS)
      .maybeSingle<PrescriptionRow>();

    if (error) {
      // Lost a race with an issue/sign: the 0066 trigger is the backstop.
      if (error.message?.includes('prescription_signed')) {
        assertPrescriptionMutable({ source: 'consultation', signed_at: 'now' });
      }
      this.logger.error(`Failed to update prescription ${id}: ${error.message}`);
      throw new InternalServerErrorException('Failed to update prescription');
    }
    if (!data) {
      throw new NotFoundException('Prescription not found');
    }
    await this.auditLog.record({
      actor: actorUser,
      action: 'prescriptions.status_change',
      resourceType: 'prescriptions',
      resourceId: id,
      metadata: { status },
    });
    return data;
  }

  // ── Internals ───────────────────────────────────────────────────────────────

  /** Creates a signed URL for a row's stored object path. */
  private async signFor(row: PrescriptionRow): Promise<{ url: string; expiresIn: number }> {
    if (!row.file_url) {
      throw new NotFoundException('Prescription has no file');
    }

    const { data, error } = await this.supabase.client.storage
      .from(PRESCRIPTIONS_BUCKET)
      .createSignedUrl(row.file_url, SIGNED_URL_TTL);

    if (error || !data?.signedUrl) {
      throw new InternalServerErrorException('Failed to generate download URL');
    }
    return { url: data.signedUrl, expiresIn: SIGNED_URL_TTL };
  }

  /** Fetches a single prescription row by id, or null if absent. */
  private async fetchById(id: string): Promise<PrescriptionRow | null> {
    const { data, error } = await this.supabase.client
      .from('prescriptions')
      .select(PRESCRIPTION_COLUMNS)
      .eq('id', id)
      .maybeSingle<PrescriptionRow>();

    if (error) {
      throw new InternalServerErrorException('Failed to load prescription');
    }
    return data ?? null;
  }

  /** 404s unless [orderId] belongs to [customerId]. */
  private async assertOwnOrder(customerId: string, orderId: string): Promise<void> {
    const { data, error } = await this.supabase.client
      .from('orders')
      .select('id')
      .eq('id', orderId)
      .eq('customer_id', customerId)
      .maybeSingle<{ id: string }>();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Order not found');
  }

  /**
   * Resolves the caller's `customers.id` from their `auth_user_id` (JWT
   * subject). Throws 403 if no customer row exists — read paths require an
   * existing customer record.
   */
  private async resolveCustomerId(user: AuthUser): Promise<string> {
    const { data, error } = await this.supabase.client
      .from('customers')
      .select('id')
      .eq('auth_user_id', user.id)
      .maybeSingle<{ id: string }>();

    if (error) {
      throw new InternalServerErrorException('Failed to resolve customer');
    }
    if (!data) {
      throw new ForbiddenException('No customer profile for this account');
    }
    return data.id;
  }

  /**
   * Resolves the caller's `customers.id`, creating the row on first use so an
   * upload is never lost for an authenticated user without a profile row yet.
   */
  private async resolveOrCreateCustomerId(user: AuthUser): Promise<string> {
    const { data, error } = await this.supabase.client
      .from('customers')
      .select('id')
      .eq('auth_user_id', user.id)
      .maybeSingle<{ id: string }>();

    if (error) {
      throw new InternalServerErrorException('Failed to resolve customer');
    }
    if (data) return data.id;

    const { data: created, error: createError } = await this.supabase.client
      .from('customers')
      .insert({ auth_user_id: user.id, email: user.email ?? null })
      .select('id')
      .single<{ id: string }>();

    if (createError || !created) {
      throw new InternalServerErrorException('Failed to create customer');
    }
    return created.id;
  }

  /**
   * Sanitizes an uploaded filename to a safe, bucket-friendly slug while
   * preserving the extension. Prevents path traversal / odd characters in the
   * object key.
   */
  private sanitizeName(originalName: string): string {
    const fallback = 'prescription';
    const name = (originalName ?? '').trim();
    if (!name) return `${fallback}.bin`;

    const lastDot = name.lastIndexOf('.');
    const base = lastDot > 0 ? name.slice(0, lastDot) : name;
    const ext = lastDot > 0 ? name.slice(lastDot + 1) : '';

    const safeBase =
      base
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || fallback;
    const safeExt = ext
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 8);

    return safeExt ? `${safeBase}.${safeExt}` : safeBase;
  }
}
