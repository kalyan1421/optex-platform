import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { PushService } from '../push/push.service';
import type { BroadcastDto } from './dto/messaging.dto';

/** SPEC-12 E: at most one broadcast per 10 minutes. */
export const BROADCAST_MIN_INTERVAL_SECONDS = 600;

/** Broadcasts honour the `offer` mute: they are marketing, not transactional. */
const BROADCAST_CATEGORY = 'offer' as const;

export interface BroadcastView {
  id: string;
  title: string;
  body: string;
  link: string | null;
  audience: 'all' | 'branch';
  branchId: string | null;
  branchName: string | null;
  status: 'sending' | 'sent' | 'failed';
  devicesAttempted: number;
  devicesDelivered: number;
  error: string | null;
  createdBy: string | null;
  createdAt: string;
  finishedAt: string | null;
}

interface BroadcastRow {
  id: string;
  title: string;
  body: string;
  link: string | null;
  audience: 'all' | 'branch';
  branch_id: string | null;
  status: 'sending' | 'sent' | 'failed';
  devices_attempted: number;
  devices_delivered: number;
  error: string | null;
  created_by: string | null;
  created_at: string;
  finished_at: string | null;
  branch?: { name: string } | { name: string }[] | null;
}

const COLUMNS =
  'id, title, body, link, audience, branch_id, status, devices_attempted, devices_delivered, error, created_by, created_at, finished_at, branch:branches(name)';

/**
 * Admin push broadcast (SPEC-12 E, migration 0105).
 *
 * Sends one title/body/link to every app user, or to the customers of a branch,
 * skipping devices that muted offers. The send runs after the response: the
 * request answers 202 with the broadcast in `sending`, and the row moves to
 * `sent` or `failed` with device counts when it finishes. The outcome is also
 * written to `notification_log` (channel push, terminal status) by
 * `PushService`, recipient `broadcast:<id>`.
 *
 * Rate limit and history live in `notification_broadcasts`; the claim is atomic
 * across replicas (`claim_notification_broadcast`).
 */
@Injectable()
export class BroadcastService {
  private readonly logger = new Logger(BroadcastService.name);
  /** Sends still running in this process (tests wait on these). */
  private readonly running = new Set<Promise<void>>();

  constructor(
    private readonly supabase: SupabaseService,
    private readonly push: PushService,
    private readonly auditLog: AuditLogService,
  ) {}

  private get db() {
    return this.supabase.client;
  }

  async send(dto: BroadcastDto, user: AuthUser): Promise<BroadcastView> {
    if (!this.push.isConfigured()) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        error: 'Service Unavailable',
        code: 'PUSH_NOT_CONFIGURED',
        message:
          'Push notifications are not configured on the server (FCM_SERVICE_ACCOUNT_JSON is not set), so nothing can be broadcast. SMS and email are unaffected.',
      });
    }

    const title = dto.title.trim();
    const body = dto.body.trim();
    if (!title || !body) throw new BadRequestException('Title and message are required');
    const link = dto.link?.trim() || null;
    const branchId = dto.audience === 'branch' ? (dto.branchId ?? null) : null;
    if (dto.audience === 'branch') {
      if (!branchId) throw new BadRequestException('Choose a branch');
      const { data, error } = await this.db
        .from('branches')
        .select('id')
        .eq('id', branchId)
        .maybeSingle();
      if (error) throw toHttpException(error);
      if (!data) throw new NotFoundException('Branch not found');
    }

    const { data: claimed, error: claimError } = await this.db.rpc('claim_notification_broadcast', {
      p_title: title,
      p_body: body,
      p_link: link,
      p_audience: dto.audience,
      p_branch_id: branchId,
      p_created_by: user.id,
      p_min_interval_seconds: BROADCAST_MIN_INTERVAL_SECONDS,
    });
    if (claimError) throw toHttpException(claimError);
    const claim = (Array.isArray(claimed) ? claimed[0] : claimed) as {
      id: string | null;
      next_allowed_at: string | null;
    } | null;

    if (!claim?.id) {
      const next = claim?.next_allowed_at ? new Date(claim.next_allowed_at) : null;
      const retryAfterSeconds = next
        ? Math.max(1, Math.ceil((next.getTime() - Date.now()) / 1000))
        : BROADCAST_MIN_INTERVAL_SECONDS;
      throw new HttpException(
        {
          statusCode: 429,
          error: 'Too Many Requests',
          code: 'BROADCAST_RATE_LIMITED',
          message: `Only one broadcast can be sent every 10 minutes. Try again in ${Math.ceil(
            retryAfterSeconds / 60,
          )} minute(s).`,
          nextAllowedAt: next?.toISOString() ?? null,
          retryAfterSeconds,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const id = claim.id;
    await this.auditLog.record({
      actor: user,
      action: 'notifications.broadcast',
      resourceType: 'notification_broadcasts',
      resourceId: id,
      after: { title, body, link, audience: dto.audience, branchId },
    });

    const task = this.deliver(id, { title, body, link }, branchId).finally(() => {
      this.running.delete(task);
    });
    this.running.add(task);

    return this.get(id);
  }

  async list(limit = 20): Promise<BroadcastView[]> {
    const { data, error } = await this.db
      .from('notification_broadcasts')
      .select(COLUMNS)
      .order('created_at', { ascending: false })
      .limit(Math.min(Math.max(limit, 1), 100));
    if (error) throw toHttpException(error);
    return ((data ?? []) as BroadcastRow[]).map(toView);
  }

  async get(id: string): Promise<BroadcastView> {
    const { data, error } = await this.db
      .from('notification_broadcasts')
      .select(COLUMNS)
      .eq('id', id)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Broadcast not found');
    return toView(data as BroadcastRow);
  }

  /** Resolves when every send started by this process has finished. */
  async idle(): Promise<void> {
    while (this.running.size > 0) await Promise.allSettled([...this.running]);
  }

  /** The send itself. Never throws: the outcome is written to the row. */
  private async deliver(
    id: string,
    content: { title: string; body: string; link: string | null },
    branchId: string | null,
  ): Promise<void> {
    let patch: Record<string, unknown>;
    try {
      const outcome = await this.push.broadcast(
        { category: BROADCAST_CATEGORY, ...content },
        { branchId, recipient: `broadcast:${id}`, alwaysLog: true },
      );
      const failed = outcome.error !== null && outcome.delivered === 0;
      patch = {
        status: failed ? 'failed' : 'sent',
        devices_attempted: outcome.attempted,
        devices_delivered: outcome.delivered,
        error: outcome.error,
      };
    } catch (err) {
      patch = { status: 'failed', error: (err as Error).message.slice(0, 300) };
    }

    const { error } = await this.db
      .from('notification_broadcasts')
      .update({ ...patch, finished_at: new Date().toISOString() })
      .eq('id', id);
    if (error) this.logger.error(`Could not record broadcast ${id} outcome: ${error.message}`);
  }
}

function toView(r: BroadcastRow): BroadcastView {
  const branch = Array.isArray(r.branch) ? r.branch[0] : r.branch;
  return {
    id: r.id,
    title: r.title,
    body: r.body,
    link: r.link,
    audience: r.audience,
    branchId: r.branch_id,
    branchName: branch?.name ?? null,
    status: r.status,
    devicesAttempted: r.devices_attempted,
    devicesDelivered: r.devices_delivered,
    error: r.error,
    createdBy: r.created_by,
    createdAt: r.created_at,
    finishedAt: r.finished_at,
  };
}
