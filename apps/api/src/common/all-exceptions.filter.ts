import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { captureServerError } from '../observability/sentry';

interface ErrorResponseBody {
  statusCode: number;
  code: string;
  error: string;
  message: string | string[];
  path: string;
  requestId?: string;
  timestamp: string;
  retryAfterSeconds?: number;
}

/**
 * Catch-all exception filter producing a consistent JSON error envelope.
 *
 * - `HttpException`s are mapped to their status/message.
 * - Everything else becomes a 500 with a generic message (no stack leak).
 * - Stack traces are only logged, never returned; in production we also avoid
 *   echoing internal error details to the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request & { id?: string }>();

    const { statusCode, code, error, message, ...extra } = this.resolveError(exception);

    const requestId =
      (request.id as string | undefined) ?? (request.headers['x-request-id'] as string | undefined);

    const body: ErrorResponseBody = {
      ...extra,
      statusCode,
      code,
      error,
      message,
      path: request.url,
      requestId,
      timestamp: new Date().toISOString(),
    };

    if (statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${request.method} ${request.url} -> ${statusCode}${this.describeCause(exception)}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
      // Only unexpected failures go to error monitoring (no-op without
      // SENTRY_DSN). The route pattern, not the URL, so ids and query strings
      // never become tags.
      captureServerError(exception, {
        method: request.method,
        route: (request as Request & { route?: { path?: string } }).route?.path,
        requestId,
        status: statusCode,
      });
    } else {
      // The cause of a 4xx (e.g. the PostgREST error behind a generic 400 from
      // `toHttpException`) is logged here, never sent to the client.
      this.logger.warn(
        `${request.method} ${request.url} -> ${statusCode} (${code})${this.describeCause(exception)}`,
      );
    }

    response.status(statusCode).json(body);
  }

  private resolveError(exception: unknown): {
    statusCode: number;
    code: string;
    error: string;
    message: string | string[];
    retryAfterSeconds?: number;
  } {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const payload = exception.getResponse();

      let message: string | string[] = exception.message;
      let error = exception.name;
      let code = this.codeFromStatus(statusCode);
      let extra: Record<string, unknown> = {};

      if (typeof payload === 'object' && payload !== null) {
        const obj = payload as Record<string, unknown>;
        if (obj['message'] !== undefined) {
          message = obj['message'] as string | string[];
        }
        if (typeof obj['error'] === 'string') {
          error = obj['error'];
        }
        // C7: a stable, machine-readable code a service chose (e.g.
        // `OPEN_ORDERS`, `ORDER_NOT_PAYABLE`) replaces the generic
        // status-derived one, so clients branch on it rather than on text.
        if (typeof obj['code'] === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(obj['code'])) {
          code = obj['code'];
        }
        if (typeof obj['retryAfterSeconds'] === 'number') {
          extra = { retryAfterSeconds: obj['retryAfterSeconds'] };
        }
      } else if (typeof payload === 'string') {
        message = payload;
      }

      return { statusCode, code, error, message, ...extra };
    }

    // Express body-parser rejects a request before Nest routes it (body over the
    // size limit, invalid JSON, unsupported charset or encoding) by throwing an
    // `http-errors` error: a 4xx `status` plus `expose: true`, the library's own
    // flag that the status is a client fault. Those used to fall through to the
    // 500 below, so an oversized POST was logged and alerted as a server crash.
    // Only the status is trusted; the message is replaced with our own text
    // because body-parser's can quote fragments of the client's payload.
    const clientError = this.exposedClientError(exception);
    if (clientError) return clientError;

    // Unknown / unexpected error -> 500. NEVER echo the raw error message to the
    // client (it can leak DB errors, file paths, and Supabase internals — a
    // recon aid). The full stack is logged server-side in `catch()`; correlate
    // via the `requestId` returned in the envelope.
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_SERVER_ERROR',
      error: 'Internal Server Error',
      message: 'An unexpected error occurred',
    };
  }

  /**
   * The underlying error behind a 5xx, for the log only. A 503 from
   * `toHttpException` carries a fixed client message; this is where the actual
   * `TypeError: fetch failed` or `PGRST001` shows up. `details` is skipped: for
   * a fetch failure it is just the stack of the rejected `fetch`.
   */
  private describeCause(exception: unknown): string {
    const cause = exception instanceof Error ? exception.cause : undefined;
    if (cause === undefined || cause === null) return '';
    if (typeof cause !== 'object') return ` (cause: ${String(cause)})`;
    const { code, message } = cause as { code?: unknown; message?: unknown };
    const prefix = typeof code === 'string' && code !== '' ? `[${code}] ` : '';
    return ` (cause: ${prefix}${String(message)})`;
  }

  private exposedClientError(
    exception: unknown,
  ): { statusCode: number; code: string; error: string; message: string } | null {
    if (typeof exception !== 'object' || exception === null) return null;
    const e = exception as { status?: unknown; statusCode?: unknown; expose?: unknown };
    const status = typeof e.status === 'number' ? e.status : e.statusCode;
    if (e.expose !== true || typeof status !== 'number' || status < 400 || status > 499) {
      return null;
    }
    const messages: Record<number, string> = {
      400: 'The request body could not be read',
      413: 'The request body is too large',
      415: 'The request body encoding or charset is not supported',
    };
    return {
      statusCode: status,
      code: this.codeFromStatus(status),
      error:
        status === 413
          ? 'Payload Too Large'
          : status === 415
            ? 'Unsupported Media Type'
            : 'Bad Request',
      message: messages[status] ?? 'The request could not be processed',
    };
  }

  private codeFromStatus(status: number): string {
    const key = Object.keys(HttpStatus).find(
      (k) => (HttpStatus as Record<string, unknown>)[k] === status,
    );
    return key ?? `HTTP_${status}`;
  }
}
