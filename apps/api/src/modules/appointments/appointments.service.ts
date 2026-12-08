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
import { paginated, pageRange, resolveSort, type Paginated } from '../../common/pagination';
import { sanitizeSearchTerm } from '../../common/search-term';
import { toHttpException } from '../../common/supabase-error';
import { csvDocument } from '../../common/csv';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { CustomerNotificationsService } from '../customer-notifications/customer-notifications.service';
import { SmsService } from '../notifications/sms.service';
import { ConsentsService } from '../consents/consents.service';
import type { AuthUser } from '../../auth/auth-user';
import type { CreateAppointmentDto } from './dto/create-appointment.dto';
import type { RescheduleAppointmentDto } from './dto/reschedule-appointment.dto';
import type { AdminAppointmentQueryDto } from './dto/admin-appointment-query.dto';
import type { UpdateAppointmentDto } from './dto/update-appointment.dto';
import type { SlotsResponseDto } from './dto/slots-response.dto';
import {
  generateSlots,
  normalizeDayBreaks,
  normalizeSlotMinutes,
  type Weekday,
  type Window,
} from './slot-schedule';
import { applyClosures, type ClosureLike } from './closures';
import type { DoctorLeave, DoctorShift } from './doctor-availability';
import {
  availableSlots,
  checkSlot,
  type BookingInterval,
  type SlotAvailabilityInput,
} from './slot-availability';
import {
  DEFAULT_APPOINTMENT_STATUS,
  type AdminAppointmentDto,
  type AppointmentDto,
  type AppointmentStatus,
  type AppointmentType,
} from './dto/appointment.dto';

/** SPEC-12 B: cap on one admin CSV export (same as the orders export). */
const ADMIN_EXPORT_MAX_ROWS = 10_000;

/**
 * PostgREST returns an embedded to-one join as either an object or a
 * single-element array depending on how it infers the relationship. Against
 * the current schema both resolve to objects, so this is defensive — but the
 * admin panel reads `row.customer?.full_name`, which is `undefined` on the
 * array shape and would silently render every real booking as "Guest".
 */
function normalizeAdminAppointmentRows(data: unknown): AdminAppointmentDto[] {
  type RawEmbed<T> = T | T[] | null;
  type RawAdminAppointmentRow = Omit<AdminAppointmentDto, 'customer' | 'branch'> & {
    customer: RawEmbed<NonNullable<AdminAppointmentDto['customer']>>;
    branch: RawEmbed<NonNullable<AdminAppointmentDto['branch']>>;
  };
  const unwrap = <T>(embed: RawEmbed<T>): T | null =>
    Array.isArray(embed) ? (embed[0] ?? null) : embed;
  return ((data ?? []) as RawAdminAppointmentRow[]).map((row) => ({
    ...row,
    customer: unwrap(row.customer),
    branch: unwrap(row.branch),
  }));
}

/** Columns selected from `appointments`. Mirrors the schema exactly. */
const APPOINTMENT_COLUMNS =
  'id, customer_id, branch_id, type, scheduled_at, status, contact_name, contact_phone, notes, created_at, consultation_type_id, optometrist_id, checked_in_at';

/**
 * Admin listing needs the customer and branch NAMES, not just their uuids —
 * otherwise the panel has nothing human-readable to render and has to join
 * client-side against Supabase, which is what gap G-9 was about. Mirrors the
 * approach already used for admin reviews.
 */
const ADMIN_APPOINTMENT_COLUMNS = `${APPOINTMENT_COLUMNS}, customer:customers(full_name, email, phone), branch:branches(name)`;

/**
 * In-app notification copy for an admin-driven status change
 * (`updateForAdmin`). `pending` is absent — nothing reaches it from that
 * path (it's only the just-booked default); `cancelled`/`rescheduled` here
 * cover the admin panel's own Confirm/Reschedule/Cancel actions, distinct
 * from the customer's own `cancelOwn`/`rescheduleOwn`, which send their own
 * copy directly.
 */
const APPOINTMENT_STATUS_NOTIFICATION_COPY: Partial<
  Record<AppointmentStatus, { title: string; body: string }>
> = {
  confirmed: {
    title: 'Appointment confirmed',
    body: 'Your appointment has been confirmed.',
  },
  rescheduled: {
    title: 'Appointment rescheduled',
    body: 'Your appointment time has changed — check the new date and time.',
  },
  cancelled: {
    title: 'Appointment cancelled',
    body: 'Your appointment has been cancelled by the branch.',
  },
  no_show: {
    title: 'We missed you',
    body: 'You were marked as not attending your appointment. Book a new time whenever suits you.',
  },
  completed: {
    title: 'Appointment completed',
    body: 'Your appointment has been marked complete. Thanks for visiting Optex.',
  },
};

/**
 * Africa/Nairobi has a fixed +03:00 offset year-round (no DST). All wall-clock
 * `date` + `time` inputs are interpreted in this zone, and stored `scheduled_at`
 * (UTC) is read back in this zone to derive the local slot time.
 */
const NAIROBI_OFFSET = '+03:00';
const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Short weekday keys matching `branches.hours` jsonb keys. Sunday-indexed. */
const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/**
 * Message raised by the `appointments_enforce_capacity` trigger (0018) when
 * a slot is already at its configured capacity. Matched on message text,
 * not the SQLSTATE alone (the default P0001 for a bare `RAISE EXCEPTION`),
 * since other functions in this schema (`place_order`) also raise plain
 * P0001 exceptions for unrelated reasons.
 */
const SLOT_AT_CAPACITY_MESSAGE = 'appointment_slot_at_capacity';

/**
 * Slim per-weekday window shape shared by `hours` and `breaks` —
 * `{ mon: ["09:00","18:00"], sun: null, ... }`.
 */
type WeekdayWindows = Record<string, [string, string] | null | undefined>;

/**
 * APPOINTMENTS domain logic (basic SOW flow — no doctor concept).
 *
 * The service-role client bypasses RLS, so ownership is enforced here in code:
 * `appointments.customer_id` references `customers.id`, resolved from the
 * caller's `auth_user_id` (JWT `user.id`) before any customer-scoped read or
 * write. Slot times are Africa/Nairobi wall-clock combined with the stored
 * `scheduled_at` timestamptz.
 */
@Injectable()
export class AppointmentsService {
  private readonly logger = new Logger(AppointmentsService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly sms: SmsService,
    private readonly auditLog: AuditLogService,
    private readonly notifications: CustomerNotificationsService,
    @Optional() private readonly consents?: ConsentsService,
  ) {}

  // ─── Public: availability ──────────────────────────────────────────────────

  /**
   * Returns the free `HH:MM` slot start times for `branchId` on `date`.
   * Candidate slots come from the branch's `hours` for that weekday (sliced on
   * the branch `slot_minutes`, migration 0072); slots already taken by non-cancelled appointments are
   * excluded.
   */
  async getAvailableSlots(
    branchId: string,
    date: string,
    optometristId?: string,
    consultationTypeId?: string,
  ): Promise<SlotsResponseDto> {
    // A consultation type longer than the slot occupies every slot it
    // overlaps (0082 durations), so the free starts depend on what is booked.
    const durationMinutes = consultationTypeId
      ? await this.assertActiveConsultationType(consultationTypeId)
      : null;
    const { hours, breaks, slotMinutes } = await this.loadBranchSchedule(branchId);
    const dayKey = WEEKDAY_KEYS[this.weekdayIndex(date)];
    const window = hours?.[dayKey];

    // Closed that day (null or omitted) → no slots.
    if (!window || !Array.isArray(window) || window.length < 2) {
      return { branchId, date, slots: [], slotMinutes, closedReason: null, closures: [] };
    }

    // Public holidays and one-off closures (migration 0087): `applyClosures`
    // supplies the reason and the list for the response; the per-slot check
    // below applies them over each visit's whole duration.
    const closures = await this.loadClosures(branchId, date);
    const closure = applyClosures(
      generateSlots(window[0], window[1], normalizeDayBreaks(breaks?.[dayKey]), slotMinutes),
      slotMinutes,
      closures,
    );
    const input = await this.availabilityInput(branchId, date, {
      closures,
      durationMinutes,
      optometristId: optometristId ?? null,
    });

    // P-06: a slot that has already started is not available, whether that is
    // last year or twenty minutes ago. Without this, asking for 2020-01-01
    // returned a full day of times — the booking guard in
    // `assertSlotBookable()` would then reject them, but only after the
    // customer had picked one, which is a worse way to learn it. Filtering
    // here also stops today's already-passed morning slots being offered in
    // the afternoon.
    const now = Date.now();
    const slots = (input ? availableSlots(input) : []).filter(
      (t) => new Date(this.toUtcIso(date, t)).getTime() >= now,
    );

    return {
      branchId,
      date,
      slots,
      slotMinutes,
      closedReason: closure.closedReason,
      closures: closure.closures,
    };
  }

  // ─── Customer: create / read / cancel / reschedule ─────────────────────────

  /**
   * Books an appointment for the caller. Resolves `customer_id`, validates the
   * slot falls within branch hours and is free, inserts with the schema default
   * status (`pending`), then sends a best-effort confirmation SMS.
   */
  async create(user: AuthUser, dto: CreateAppointmentDto): Promise<AppointmentDto> {
    const customerId = await this.resolveCustomerId(user);
    // Health-data consent (R5 follow-ups); a no-op unless HEALTH_CONSENT_REQUIRED=true.
    await this.consents?.assertHealthConsent(user);

    const durationMinutes = dto.consultationTypeId
      ? await this.assertActiveConsultationType(dto.consultationTypeId)
      : null;
    if (dto.optometristId) await this.assertBranchOptometrist(dto.optometristId, dto.branchId);

    await this.assertSlotBookable(
      dto.branchId,
      dto.date,
      dto.time,
      undefined,
      dto.optometristId,
      durationMinutes,
    );

    const scheduledAt = this.toUtcIso(dto.date, dto.time);
    const type: AppointmentType = dto.type ?? 'eye_test';

    const { data, error } = await this.supabase.client
      .from('appointments')
      .insert({
        customer_id: customerId,
        branch_id: dto.branchId,
        type,
        scheduled_at: scheduledAt,
        status: DEFAULT_APPOINTMENT_STATUS,
        notes: dto.notes ?? null,
        ...(dto.consultationTypeId ? { consultation_type_id: dto.consultationTypeId } : {}),
        ...(dto.optometristId ? { optometrist_id: dto.optometristId } : {}),
      })
      .select(APPOINTMENT_COLUMNS)
      .single<AppointmentDto>();

    if (error || !data) {
      // `assertSlotBookable()`'s check is advisory — the `appointments_enforce_capacity`
      // trigger (migration 0018) is what actually stops concurrent requests from
      // together exceeding the branch's configured capacity. A match on this
      // message here means the race the check alone cannot close: same response
      // as the check catching it sequentially.
      if (error?.message?.includes(SLOT_AT_CAPACITY_MESSAGE)) {
        throw new ConflictException('That slot is already booked');
      }
      this.logger.error(`Failed to create appointment: ${error?.message}`);
      throw new InternalServerErrorException('Failed to create appointment');
    }

    await this.sendConfirmationSms(customerId, dto.branchId, dto.date, dto.time);
    void this.notifications.notify(
      customerId,
      'appointment',
      'Appointment booked',
      `Your appointment is booked for ${dto.date} at ${dto.time}.`,
      '/appointments',
    );

    return data;
  }

  /** Lists the caller's own bookings, soonest upcoming first by schedule. */
  async listForCustomer(user: AuthUser): Promise<AppointmentDto[]> {
    const customerId = await this.resolveCustomerId(user);

    const { data, error } = await this.supabase.client
      .from('appointments')
      .select(APPOINTMENT_COLUMNS)
      .eq('customer_id', customerId)
      .order('scheduled_at', { ascending: true });

    if (error) {
      this.logger.error(`Failed to list appointments: ${error.message}`);
      throw new InternalServerErrorException('Failed to list appointments');
    }
    return (data ?? []) as AppointmentDto[];
  }

  /**
   * Cancels one of the caller's own bookings (sets status `cancelled`).
   * Idempotent-ish: re-cancelling an already-cancelled booking is a 409.
   */
  async cancelOwn(user: AuthUser, id: string): Promise<AppointmentDto> {
    const customerId = await this.resolveCustomerId(user);
    const existing = await this.findOwned(id, customerId);

    if (existing.status === 'cancelled') {
      throw new ConflictException('Appointment is already cancelled');
    }
    if (existing.status === 'completed' || existing.status === 'no_show') {
      throw new ConflictException(
        `A ${existing.status === 'no_show' ? 'missed' : 'completed'} appointment cannot be cancelled`,
      );
    }

    const updated = await this.applyUpdate(id, { status: 'cancelled' });
    void this.notifications.notify(
      customerId,
      'appointment',
      'Appointment cancelled',
      `Your appointment has been cancelled.`,
      '/appointments',
    );
    return updated;
  }

  /**
   * Reschedules one of the caller's own bookings to a new slot. Validates the
   * new slot is within branch hours and free, then sets status `rescheduled`.
   */
  async rescheduleOwn(
    user: AuthUser,
    id: string,
    dto: RescheduleAppointmentDto,
  ): Promise<AppointmentDto> {
    const customerId = await this.resolveCustomerId(user);
    const existing = await this.findOwned(id, customerId);

    if (
      existing.status === 'cancelled' ||
      existing.status === 'completed' ||
      existing.status === 'no_show'
    ) {
      throw new ConflictException(`A ${existing.status} appointment cannot be rescheduled`);
    }

    await this.assertSlotBookable(
      existing.branch_id,
      dto.date,
      dto.time,
      id,
      existing.optometrist_id,
      await this.consultationDuration(existing.consultation_type_id),
    );

    const updated = await this.applyUpdate(id, {
      scheduled_at: this.toUtcIso(dto.date, dto.time),
      status: 'rescheduled',
    });
    void this.notifications.notify(
      customerId,
      'appointment',
      'Appointment rescheduled',
      `Your appointment has been moved to ${dto.date} at ${dto.time}.`,
      '/appointments',
    );
    return updated;
  }

  // ─── Admin ──────────────────────────────────────────────────────────────────

  /**
   * Lists appointments for the admin panel, with optional filters.
   *
   * R1 1b (branch scoping): a branch-scoped caller (Branch Manager/Staff,
   * `user.branchId` set) always sees only their own branch — `query.branchId`
   * is IGNORED for them rather than merged with it, so a branch-scoped caller
   * cannot widen their own view by passing a different branch in the query
   * string. Non-branch-scoped callers (Super Admin) keep today's behaviour:
   * the client's filter, or every branch when omitted.
   */
  async listForAdmin(
    query: AdminAppointmentQueryDto,
    user: AuthUser,
  ): Promise<Paginated<AdminAppointmentDto>> {
    // Wave 3: server-side pages replace F-14's `.limit(500)` cap.
    const { page, pageSize, from, to } = pageRange(query.page, query.pageSize);
    const sort = resolveSort(
      query.sort,
      { scheduled_at: 'scheduled_at', created_at: 'created_at', status: 'status' },
      'scheduled_at',
      query.sortDir,
    );

    const built = await this.adminAppointmentsQuery(query, user, sort, true);
    if (!built) return paginated([], page, pageSize, 0);
    const q = built.q;

    const { data, error, count } = await q.range(from, to);
    if (error) {
      this.logger.error(`Failed to list appointments (admin): ${error.message}`);
      throw new InternalServerErrorException('Failed to list appointments');
    }

    const rows = normalizeAdminAppointmentRows(data);
    return paginated(rows, page, pageSize, count);
  }

  /**
   * SPEC-12 B: the admin list's filters and branch scope as CSV (max 10k
   * rows), so an export can never show a row the list would not.
   */
  async exportForAdminCsv(query: AdminAppointmentQueryDto, user: AuthUser): Promise<string> {
    const sort = resolveSort(
      query.sort,
      { scheduled_at: 'scheduled_at', created_at: 'created_at', status: 'status' },
      'scheduled_at',
      query.sortDir,
    );
    const rows: AdminAppointmentDto[] = [];
    const chunk = 1000;
    for (let offset = 0; offset < ADMIN_EXPORT_MAX_ROWS; offset += chunk) {
      // A fresh builder per chunk: `.range()` mutates the builder it is called on.
      const built = await this.adminAppointmentsQuery(query, user, sort, false);
      if (!built) break;
      const { data, error } = await built.q.range(
        offset,
        Math.min(offset + chunk, ADMIN_EXPORT_MAX_ROWS) - 1,
      );
      if (error) throw toHttpException(error);
      const page = normalizeAdminAppointmentRows(data);
      rows.push(...page);
      if (page.length < chunk) break;
    }
    return csvDocument(
      [
        'scheduled_at',
        'status',
        'type',
        'branch',
        'contact_name',
        'contact_phone',
        'customer_name',
        'customer_email',
        'customer_phone',
        'notes',
        'checked_in_at',
        'created_at',
        'appointment_id',
      ],
      rows.map((r) => [
        r.scheduled_at,
        r.status,
        r.type,
        r.branch?.name,
        r.contact_name,
        r.contact_phone,
        r.customer?.full_name,
        r.customer?.email,
        r.customer?.phone,
        r.notes,
        r.checked_in_at,
        r.created_at,
        r.id,
      ]),
    );
  }

  /**
   * Shared filter builder for the admin list and export. Returns the builder
   * wrapped in an object (a PostgREST builder is a thenable, so returning it
   * bare from an async function would run it), or null when the search
   * reduced to nothing and the answer is an empty set.
   */
  private async adminAppointmentsQuery(
    query: AdminAppointmentQueryDto,
    user: AuthUser,
    sort: { column: string; ascending: boolean },
    withCount: boolean,
  ) {
    let q = this.supabase.client
      .from('appointments')
      .select(ADMIN_APPOINTMENT_COLUMNS, withCount ? { count: 'exact' } : undefined)
      .order(sort.column, { ascending: sort.ascending })
      .order('id', { ascending: true });

    const branchFilter = user.branchId ?? query.branchId;
    if (branchFilter) q = q.eq('branch_id', branchFilter);
    if (query.status) q = q.eq('status', query.status);
    if (query.date) {
      // Half-open [startOfDay, startOfNextDay) range in UTC for the local date.
      const start = this.toUtcIso(query.date, '00:00');
      const end = new Date(new Date(start).getTime() + 24 * 60 * 60 * 1000).toISOString();
      q = q.gte('scheduled_at', start).lt('scheduled_at', end);
    }
    if (query.from) q = q.gte('scheduled_at', this.toUtcIso(query.from, '00:00'));
    if (query.to) {
      const end = new Date(
        new Date(this.toUtcIso(query.to, '00:00')).getTime() + 24 * 60 * 60 * 1000,
      ).toISOString();
      q = q.lt('scheduled_at', end);
    }

    // Search: contact name/phone on the booking, or the linked customer's
    // name/email/phone (resolved first — PostgREST cannot OR across an embed).
    const term = sanitizeSearchTerm(query.search);
    if (query.search?.trim() && !term) return null;
    if (term) {
      const clauses = [`contact_name.ilike.*${term}*`, `contact_phone.ilike.*${term}*`];
      const customerIds = await this.searchCustomerIds(term);
      if (customerIds.length > 0) clauses.push(`customer_id.in.(${customerIds.join(',')})`);
      q = q.or(clauses.join(','));
    }
    return { q };
  }

  /** Customer ids whose name, email or phone matches `term` (max 200). */
  private async searchCustomerIds(term: string): Promise<string[]> {
    const clauses = [`full_name.ilike.*${term}*`, `email.ilike.*${term}*`];
    const digits = term.replace(/\D/g, '');
    if (digits.length >= 6) clauses.push(`phone.ilike.*${digits.slice(-9)}*`);
    const { data, error } = await this.supabase.client
      .from('customers')
      .select('id')
      .or(clauses.join(','))
      .limit(200);
    if (error) throw toHttpException(error);
    return ((data ?? []) as { id: string }[]).map((r) => r.id);
  }

  /**
   * Admin update: confirm / cancel / complete (via `status`) and/or reschedule
   * (via `date` + `time`). A date+time without an explicit status is treated as
   * a reschedule (`rescheduled`). The moved slot is re-validated for conflicts.
   */
  async updateForAdmin(
    id: string,
    dto: UpdateAppointmentDto,
    actorUser: AuthUser,
  ): Promise<AppointmentDto> {
    if (dto.status === undefined && dto.date === undefined && dto.time === undefined) {
      throw new BadRequestException('No updatable fields provided');
    }
    if ((dto.date === undefined) !== (dto.time === undefined)) {
      throw new BadRequestException('date and time must be provided together');
    }

    const existing = await this.findById(id);

    // C6: "did not attend" only makes sense once the slot has started.
    if (dto.status === 'no_show' && Date.parse(existing.scheduled_at) > Date.now()) {
      throw new BadRequestException(
        'An appointment can only be marked no-show once its time has passed.',
      );
    }

    const patch: AppointmentUpdate = {};

    if (dto.date !== undefined && dto.time !== undefined) {
      await this.assertSlotBookable(
        existing.branch_id,
        dto.date,
        dto.time,
        id,
        existing.optometrist_id,
        await this.consultationDuration(existing.consultation_type_id),
      );
      patch.scheduled_at = this.toUtcIso(dto.date, dto.time);
      // Default the status to `rescheduled` unless the admin set one explicitly.
      patch.status = dto.status ?? 'rescheduled';
    } else if (dto.status !== undefined) {
      patch.status = dto.status;
    }

    const updated = await this.applyUpdate(id, patch);
    await this.auditLog.record({
      actor: actorUser,
      action: 'appointments.update',
      resourceType: 'appointments',
      resourceId: id,
      after: updated,
    });

    if (updated.status !== existing.status && existing.customer_id) {
      const copy = APPOINTMENT_STATUS_NOTIFICATION_COPY[updated.status];
      if (copy) {
        void this.notifications.notify(
          existing.customer_id,
          'appointment',
          copy.title,
          copy.body,
          '/appointments',
        );
      }
    }

    return updated;
  }

  // ─── Internal helpers ────────────────────────────────────────────────────────

  /**
   * Validates a `date` + `time` is a real slot: within the branch's open hours
   * for that weekday, aligned to the slot grid, and free for the visit's whole
   * duration (`slot-availability.ts`). Pass `excludeId` when rescheduling so
   * the booking does not conflict with itself, and the consultation type's
   * `durationMinutes` (null = one slot).
   */
  private async assertSlotBookable(
    branchId: string,
    date: string,
    time: string,
    excludeId?: string,
    optometristId?: string | null,
    durationMinutes?: number | null,
  ): Promise<void> {
    // P-06: refuse a slot that has already happened.
    //
    // `IsCalendarDate` on the DTO only proves the date is a real Gregorian
    // date, not that it is in the future, and nothing downstream checked
    // either — so `date: '2020-01-01'` was accepted, the slot generator
    // returned a full day of times for it, and the row landed in the branch
    // queue with a `scheduled_at` six years in the past. Reminders for it can
    // never fire (`claim_due_reminders` looks forward), so it sits there until
    // someone cancels it by hand.
    //
    // Checked here rather than in the DTO because this is the one chokepoint
    // all three write paths funnel through — create, customer reschedule and
    // admin update — and because the comparison needs the branch's wall-clock
    // slot resolved to a real instant, which is service-layer knowledge.
    //
    // Compared against the slot's START instant, so booking during the
    // half-hour a slot belongs to is still allowed; only a slot that has
    // already begun is refused.
    if (new Date(this.toUtcIso(date, time)).getTime() < Date.now()) {
      throw new BadRequestException('That appointment time is in the past');
    }

    const input = await this.availabilityInput(branchId, date, {
      excludeId,
      durationMinutes: durationMinutes ?? null,
      optometristId: optometristId ?? null,
    });
    if (!input) {
      throw new BadRequestException('The branch is closed on the requested date');
    }

    const verdict = checkSlot(input, time);
    if (verdict.ok) return;
    switch (verdict.reason) {
      case 'not_a_slot':
        throw new BadRequestException(
          'The requested time is not an available slot for this branch',
        );
      case 'closed':
        throw new BadRequestException({
          code: 'BRANCH_CLOSED',
          message: `The branch is closed at that time: ${verdict.closure.reason}`,
        });
      case 'full':
        throw new ConflictException('That slot is already booked');
      case 'no_optometrist':
        throw new ConflictException({
          code: 'NO_OPTOMETRIST_AVAILABLE',
          message: optometristId
            ? 'The optometrist you chose is not available at that time.'
            : 'No optometrist is working at that time.',
        });
    }
  }

  /**
   * Everything `slot-availability.ts` needs for one branch and date, or null
   * when the branch is closed that weekday.
   */
  private async availabilityInput(
    branchId: string,
    date: string,
    opts: {
      excludeId?: string;
      closures?: ClosureLike[];
      durationMinutes: number | null;
      optometristId: string | null;
    },
  ): Promise<SlotAvailabilityInput | null> {
    const { hours, breaks, capacity, slotMinutes } = await this.loadBranchSchedule(branchId);
    const weekday = WEEKDAY_KEYS[this.weekdayIndex(date)];
    const window = hours?.[weekday];
    if (!window || !Array.isArray(window) || window.length < 2) return null;

    const closures = opts.closures ?? (await this.loadClosures(branchId, date));
    const bookings = await this.bookings(branchId, date, opts.excludeId);
    const { shifts, leave } = await this.loadDoctorAvailability(branchId, date);
    return {
      open: window[0],
      close: window[1],
      breaks: normalizeDayBreaks(breaks?.[weekday]) as Window[],
      closures,
      slotMinutes,
      capacity,
      durationMinutes: opts.durationMinutes,
      date,
      weekday,
      shifts,
      leave,
      optometristId: opts.optometristId,
      bookings,
    };
  }

  private async loadDoctorAvailability(
    branchId: string,
    date: string,
  ): Promise<{ shifts: DoctorShift[]; leave: DoctorLeave[] }> {
    const { data: rows, error } = await this.supabase.client
      .from('optometrist_schedules')
      .select('optometrist_id, weekday, start_time, end_time')
      .eq('branch_id', branchId)
      .returns<
        { optometrist_id: string; weekday: Weekday; start_time: string; end_time: string }[]
      >();
    if (error) {
      if (isMissingRelation(error)) return { shifts: [], leave: [] };
      throw toHttpException(error);
    }
    const shifts: DoctorShift[] = (rows ?? []).map((r) => ({
      optometristId: r.optometrist_id,
      weekday: r.weekday,
      start: r.start_time,
      end: r.end_time,
    }));
    const { data: leaveRows, error: leaveError } = await this.supabase.client
      .from('optometrist_leave')
      .select('optometrist_id, start_date, end_date')
      .lte('start_date', date)
      .gte('end_date', date)
      .returns<{ optometrist_id: string; start_date: string; end_date: string }[]>();
    if (leaveError) {
      if (isMissingRelation(leaveError)) return { shifts, leave: [] };
      throw toHttpException(leaveError);
    }
    return {
      shifts,
      leave: (leaveRows ?? []).map((l) => ({
        optometristId: l.optometrist_id,
        startDate: l.start_date,
        endDate: l.end_date,
      })),
    };
  }

  /** 400 unless the consultation type exists and is active (0082); returns its duration. */
  private async assertActiveConsultationType(id: string): Promise<number | null> {
    const { data, error } = await this.supabase.client
      .from('consultation_types')
      .select('id, active, duration_minutes')
      .eq('id', id)
      .maybeSingle<{ id: string; active: boolean; duration_minutes: number | null }>();
    if (error) throw toHttpException(error);
    if (!data || !data.active) {
      throw new BadRequestException({
        code: 'INVALID_CONSULTATION_TYPE',
        message: 'That consultation type is not available.',
      });
    }
    return data.duration_minutes ?? null;
  }

  /** An existing booking's type duration (active or not); null = no type, or none found. */
  private async consultationDuration(id: string | null | undefined): Promise<number | null> {
    if (!id) return null;
    return (await this.consultationDurations([id])).get(id) ?? null;
  }

  /**
   * `duration_minutes` per consultation type id. Tolerates the table being
   * absent (API deployed before 0082): every booking then lasts one slot.
   */
  private async consultationDurations(ids: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (ids.length === 0) return out;
    const { data, error } = await this.supabase.client
      .from('consultation_types')
      .select('id, duration_minutes')
      .in('id', ids)
      .returns<{ id: string; duration_minutes: number | null }[]>();
    if (error) {
      if (isMissingRelation(error)) return out;
      throw toHttpException(error);
    }
    for (const row of data ?? []) {
      if (row.duration_minutes) out.set(row.id, row.duration_minutes);
    }
    return out;
  }

  /** 400 unless the user is an active optometrist (doctor role) at the branch. */
  private async assertBranchOptometrist(authUserId: string, branchId: string): Promise<void> {
    const { data, error } = await this.supabase.client
      .from('staff_users')
      .select('auth_user_id')
      .eq('auth_user_id', authUserId)
      .eq('role_id', 'doctor')
      .eq('branch_id', branchId)
      .is('deactivated_at', null)
      .maybeSingle<{ auth_user_id: string }>();
    if (error) throw toHttpException(error);
    if (!data) {
      throw new BadRequestException({
        code: 'INVALID_OPTOMETRIST',
        message: 'That optometrist does not work at this branch.',
      });
    }
  }

  /**
   * A branch's non-cancelled bookings on a date: Nairobi-local `HH:MM` start,
   * the booking's own consultation type duration (null = one slot) and its
   * optometrist. Optionally excludes one id (rescheduling a booking must not
   * count it against itself).
   */
  private async bookings(
    branchId: string,
    date: string,
    excludeId?: string,
  ): Promise<BookingInterval[]> {
    const start = this.toUtcIso(date, '00:00');
    const end = new Date(new Date(start).getTime() + 24 * 60 * 60 * 1000).toISOString();

    let q = this.supabase.client
      .from('appointments')
      .select('id, scheduled_at, status, optometrist_id, consultation_type_id')
      .eq('branch_id', branchId)
      .gte('scheduled_at', start)
      .lt('scheduled_at', end)
      .neq('status', 'cancelled');

    if (excludeId) q = q.neq('id', excludeId);

    const { data, error } = await q;
    if (error) {
      this.logger.error(`Failed to load taken slots: ${error.message}`);
      throw new InternalServerErrorException('Failed to load availability');
    }

    const rows = (data ?? []) as {
      scheduled_at: string;
      optometrist_id: string | null;
      consultation_type_id: string | null;
    }[];
    const durations = await this.consultationDurations([
      ...new Set(rows.map((r) => r.consultation_type_id).filter((id): id is string => !!id)),
    ]);
    return rows.map((row) => ({
      start: this.toNairobiTime(row.scheduled_at),
      durationMinutes: row.consultation_type_id
        ? (durations.get(row.consultation_type_id) ?? null)
        : null,
      optometristId: row.optometrist_id ?? null,
    }));
  }

  /**
   * Closures (migration 0087) on `date` that apply to `branchId`: its own and
   * the all-branch ones. If the table does not exist yet (API deployed before
   * the migration) there are no closures, logged, rather than taking booking
   * down; any other read error fails the request.
   */
  private async loadClosures(branchId: string, date: string): Promise<ClosureLike[]> {
    const { data, error } = await this.supabase.client
      .from('branch_closures')
      .select('branch_id, start_time, end_time, reason')
      .eq('closed_on', date)
      .or(`branch_id.is.null,branch_id.eq.${branchId}`);
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        this.logger.error('branch_closures is missing: apply migration 0087');
        return [];
      }
      throw toHttpException(error);
    }
    return (data ?? []) as ClosureLike[];
  }

  /**
   * Loads (and validates existence of) a branch's `hours`, `breaks`,
   * `capacity` and `slot_minutes` (migration 0072).
   */
  private async loadBranchSchedule(branchId: string): Promise<{
    hours: WeekdayWindows | null;
    breaks: Record<string, unknown> | null;
    capacity: number;
    slotMinutes: number;
  }> {
    const { data, error } = await this.supabase.client
      .from('branches')
      .select('hours, breaks, capacity, slot_minutes')
      .eq('id', branchId)
      .maybeSingle<{
        hours: WeekdayWindows | null;
        breaks: Record<string, unknown> | null;
        capacity: number;
        slot_minutes: number | null;
      }>();

    if (error) {
      this.logger.error(`Failed to load branch ${branchId}: ${error.message}`);
      throw new InternalServerErrorException('Failed to load branch');
    }
    if (!data) {
      throw new NotFoundException(`Branch ${branchId} not found`);
    }
    return {
      hours: data.hours ?? null,
      breaks: data.breaks ?? null,
      capacity: data.capacity ?? 1,
      slotMinutes: normalizeSlotMinutes(data.slot_minutes),
    };
  }

  /** Fetches an appointment by id, or 404. */
  private async findById(id: string): Promise<AppointmentDto> {
    const { data, error } = await this.supabase.client
      .from('appointments')
      .select(APPOINTMENT_COLUMNS)
      .eq('id', id)
      .maybeSingle<AppointmentDto>();

    if (error) {
      this.logger.error(`Failed to fetch appointment ${id}: ${error.message}`);
      throw new InternalServerErrorException('Failed to fetch appointment');
    }
    if (!data) {
      throw new NotFoundException('Appointment not found');
    }
    return data;
  }

  /**
   * Fetches an appointment and asserts the caller owns it. A row owned by a
   * different customer is reported as 404 (not 403) to avoid leaking existence;
   * a genuinely missing row is also 404.
   */
  private async findOwned(id: string, customerId: string): Promise<AppointmentDto> {
    const appt = await this.findById(id);
    if (appt.customer_id !== customerId) {
      throw new NotFoundException('Appointment not found');
    }
    return appt;
  }

  /** Applies a patch and returns the updated row, or 404 if it vanished. */
  private async applyUpdate(id: string, patch: AppointmentUpdate): Promise<AppointmentDto> {
    const { data, error } = await this.supabase.client
      .from('appointments')
      .update(patch)
      .eq('id', id)
      .select(APPOINTMENT_COLUMNS)
      .maybeSingle<AppointmentDto>();

    if (error) {
      // Reschedules (customer and admin) both funnel through here, and both
      // race the same way `create()` does — a `scheduled_at` update can
      // collide with other bookings that land after `assertSlotBookable()`
      // last checked. Same guard, same response.
      if (error.message?.includes(SLOT_AT_CAPACITY_MESSAGE)) {
        throw new ConflictException('That slot is already booked');
      }
      this.logger.error(`Failed to update appointment ${id}: ${error.message}`);
      throw new InternalServerErrorException('Failed to update appointment');
    }
    if (!data) {
      throw new NotFoundException('Appointment not found');
    }
    return data;
  }

  /**
   * Resolves the caller's `customers.id` from their `auth_user_id` (JWT
   * subject). Appointments reference `customers.id`, so this hop is required.
   */
  private async resolveCustomerId(user: AuthUser): Promise<string> {
    const { data, error } = await this.supabase.client
      .from('customers')
      .select('id')
      .eq('auth_user_id', user.id)
      .maybeSingle<{ id: string }>();

    if (error) {
      this.logger.error(`Failed to resolve customer: ${error.message}`);
      throw new InternalServerErrorException('Failed to resolve customer');
    }
    if (!data) {
      // The customers row is created on signup; absence means the caller has no
      // profile to attach a booking to.
      throw new ForbiddenException('Customer profile not found');
    }
    return data.id;
  }

  /** Best-effort booking-confirmation SMS to the customer's phone (no-ops safely). */
  private async sendConfirmationSms(
    customerId: string,
    branchId: string,
    date: string,
    time: string,
  ): Promise<void> {
    try {
      const { data } = await this.supabase.client
        .from('customers')
        .select('phone')
        .eq('id', customerId)
        .maybeSingle<{ phone: string | null }>();

      const phone = data?.phone?.trim();
      if (!phone) return;

      await this.sms.sendSms(
        phone,
        `Your Optex Opticians appointment is booked for ${date} at ${time}. We look forward to seeing you.`,
      );
    } catch (err) {
      // Never let a notification failure roll back a successful booking.
      this.logger.warn(`Confirmation SMS skipped: ${(err as Error).message}`);
    }
  }

  // ─── Time helpers (Africa/Nairobi, fixed +03:00) ──────────────────────────────

  /** Day-of-week index (0=Sun..6=Sat) for a YYYY-MM-DD local date. */
  private weekdayIndex(date: string): number {
    // Anchor to local midnight by attaching the Nairobi offset.
    const d = new Date(`${date}T00:00:00${NAIROBI_OFFSET}`);
    if (Number.isNaN(d.getTime())) {
      throw new BadRequestException('Invalid date');
    }
    // getUTCDay on the offset-anchored instant yields the local weekday.
    return new Date(d.getTime() + NAIROBI_OFFSET_MS).getUTCDay();
  }

  /** Combines a local `date` + `time` into a UTC ISO `scheduled_at` value. */
  private toUtcIso(date: string, time: string): string {
    const d = new Date(`${date}T${time}:00${NAIROBI_OFFSET}`);
    if (Number.isNaN(d.getTime())) {
      throw new BadRequestException('Invalid date/time');
    }
    return d.toISOString();
  }

  /** Renders a stored UTC timestamp as the Nairobi-local `HH:MM` slot key. */
  private toNairobiTime(iso: string): string {
    const local = new Date(new Date(iso).getTime() + NAIROBI_OFFSET_MS);
    const hh = String(local.getUTCHours()).padStart(2, '0');
    const mm = String(local.getUTCMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
}

/** Subset of writable `appointments` columns used by service-side patches. */
interface AppointmentUpdate {
  scheduled_at?: string;
  status?: AppointmentStatus;
}

/** PostgREST/Postgres "relation does not exist" — a migration not applied yet. */
function isMissingRelation(error: { code?: string; message?: string }): boolean {
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /does not exist|could not find the table/i.test(error.message ?? '')
  );
}
