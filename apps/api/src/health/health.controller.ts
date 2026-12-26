import { Controller, Get, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../auth/decorators';
import { isUnknownColumnError, isUnknownFunctionError } from '../common/supabase-error';
import { SupabaseService } from '../supabase/supabase.service';

/** How long the readiness probe waits for the database. */
export const READY_TIMEOUT_MS = 3_000;

/**
 * Review fix (b7debde #4): columns the running code writes, by the migration
 * that adds them. Deploying the API before its migrations used to fail only
 * when a payment arrived; the readiness probe now says so up front. Probed
 * with a zero-row select, so each check costs one indexed no-op.
 */
export const SCHEMA_PROBES: { migration: string; table: string; column: string }[] = [
  { migration: '0051', table: 'orders', column: 'payment_reference' },
  { migration: '0046', table: 'customers', column: 'deleted_at' },
  { migration: '0091', table: 'orders', column: 'refunded_kes' },
  { migration: '0093', table: 'goods_received_notes', column: 'purchase_order_id' },
  { migration: '0082', table: 'appointments', column: 'checked_in_at' },
  { migration: '0099', table: 'products', column: 'image_variants' },
  // SPEC-12 F: order detail reads it; place_order (0107) writes it.
  { migration: '0106', table: 'orders', column: 'same_day_delivery' },
  // Every add to the cart that comes with a request id reads it.
  { migration: '0111', table: 'cart_add_requests', column: 'product_id' },
];

/**
 * Functions the running code calls, by the migration that adds them. A
 * function is not a column, so each is probed with a call its migration
 * defines as a no-op (writes nothing, returns null); PostgREST answers
 * `PGRST202` when the function does not exist.
 */
export const FUNCTION_PROBES: { migration: string; fn: string; args: Record<string, unknown> }[] = [
  {
    migration: '0096',
    fn: 'resolve_payment_attention',
    args: {
      p_order_id: null,
      p_transaction_id: null,
      p_provider: null,
      p_outcome: null,
      p_note: null,
      p_actor_id: null,
    },
  },
  {
    // SPEC-12 F: a home-delivery quote with no county reads, never writes.
    migration: '0107',
    fn: 'delivery_quote',
    args: {
      p_subtotal: 0,
      p_delivery_option: 'delivery',
      p_county: null,
      p_station_id: null,
      p_same_day: false,
    },
  },
  {
    // Every add to the cart goes through it. A null cart is answered with null.
    migration: '0110',
    fn: 'add_cart_item',
    args: {
      p_cart_id: null,
      p_product_id: null,
      p_quantity: null,
      p_lens_option: null,
      p_request_id: null,
    },
  },
];

interface ReadyResponse {
  status: 'ready';
  checks: { database: 'ok'; schema: 'ok' | 'missing_migrations' };
  /** Migration numbers whose columns are absent; empty when up to date. */
  missingMigrations: string[];
  latencyMs: number;
  timestamp: string;
}

interface HealthResponse {
  status: 'ok';
  uptime: number;
  timestamp: string;
}

/**
 * Liveness probe. Public so load balancers / uptime checks can hit it without
 * a token. Mounted at `/api/health` (global prefix applied in `main.ts`).
 */
@ApiTags('health')
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(private readonly supabase: SupabaseService) {}

  // F-03 FIX: exempt from rate limiting. The probe used to draw from the same
  // bucket as customer traffic, so the failure mode inverted under load — at the
  // exact moment the quota saturated, the orchestrator's health check started
  // getting 429s and would restart containers that were working fine, shedding
  // capacity at peak. The webhook receivers already skip the throttler for the
  // same class of reason.
  @Public()
  @SkipThrottle()
  @Get()
  @ApiOperation({ summary: 'Liveness check' })
  @ApiOkResponse({
    description: 'Service is up',
    schema: {
      example: {
        status: 'ok',
        uptime: 12.34,
        timestamp: '2026-06-17T00:00:00.000Z',
      },
    },
  })
  check(): HealthResponse {
    return {
      status: 'ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Readiness probe: answers 200 only when the database answers a trivial,
   * indexed read within {@link READY_TIMEOUT_MS}; otherwise 503. Point the load
   * balancer's routing check here and keep `/api/health` (no dependencies) for
   * liveness, so a database outage takes the instance out of rotation without
   * the orchestrator restarting a process that is itself healthy.
   *
   * The response names no table, host or error — the cause is logged.
   */
  @Public()
  @SkipThrottle()
  @Get('ready')
  @ApiOperation({ summary: 'Readiness check (database reachable)' })
  async ready(): Promise<ReadyResponse> {
    const started = Date.now();
    try {
      const { error } = await this.supabase.client
        .from('branches')
        .select('id', { head: true })
        .limit(1)
        .abortSignal(AbortSignal.timeout(READY_TIMEOUT_MS));
      if (error) throw new Error(error.message);
    } catch (error) {
      this.logger.warn(`Readiness check failed: ${(error as Error).message}`);
      throw new ServiceUnavailableException('The service is not ready.');
    }
    const missingMigrations = await this.missingMigrations();
    return {
      status: 'ready',
      checks: { database: 'ok', schema: missingMigrations.length ? 'missing_migrations' : 'ok' },
      missingMigrations,
      latencyMs: Date.now() - started,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Which {@link SCHEMA_PROBES} fail with an unknown-column error, and which
   * {@link FUNCTION_PROBES} with an unknown-function error. Reported,
   * not fatal: the code tolerates the gap (it retries without the column), and
   * taking every instance out of rotation over it would turn a missed migration
   * into a full outage. Any other probe error is ignored here — reachability is
   * the database check's job.
   */
  private async missingMigrations(): Promise<string[]> {
    const functionResults = FUNCTION_PROBES.map(async (probe) => {
      try {
        const { error } = await this.supabase.client
          .rpc(probe.fn, probe.args)
          .abortSignal(AbortSignal.timeout(READY_TIMEOUT_MS));
        return isUnknownFunctionError(error) ? probe.migration : null;
      } catch {
        return null;
      }
    });
    const results = await Promise.all([
      ...functionResults,
      ...SCHEMA_PROBES.map(async (probe) => {
        try {
          const { error } = await this.supabase.client
            .from(probe.table)
            .select(probe.column, { head: true })
            .limit(0)
            .abortSignal(AbortSignal.timeout(READY_TIMEOUT_MS));
          return isUnknownColumnError(error) ? probe.migration : null;
        } catch {
          return null;
        }
      }),
    ]);
    const missing = [...new Set(results.filter((m): m is string => m !== null))].sort();
    if (missing.length) {
      this.logger.error(`Database is missing migrations: ${missing.join(', ')}`);
    }
    return missing;
  }
}
