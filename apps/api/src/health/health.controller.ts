import { Controller, Get, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../auth/decorators';
import { SupabaseService } from '../supabase/supabase.service';

/** How long the readiness probe waits for the database. */
export const READY_TIMEOUT_MS = 3_000;

interface ReadyResponse {
  status: 'ready';
  checks: { database: 'ok' };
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
    return {
      status: 'ready',
      checks: { database: 'ok' },
      latencyMs: Date.now() - started,
      timestamp: new Date().toISOString(),
    };
  }
}
