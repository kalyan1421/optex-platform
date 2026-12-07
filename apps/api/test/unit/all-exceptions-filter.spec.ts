import { ArgumentsHost, BadRequestException } from '@nestjs/common';
import { AllExceptionsFilter } from '../../src/common/all-exceptions.filter';

/** Runs the filter against a fake Express response and returns what it sent. */
function run(exception: unknown): { status: number; body: Record<string, unknown> } {
  let status = 0;
  let body: Record<string, unknown> = {};
  const res = {
    status(s: number) {
      status = s;
      return this;
    },
    json(b: Record<string, unknown>) {
      body = b;
      return this;
    },
    setHeader() {
      return this;
    },
    headersSent: false,
  };
  const req = {
    method: 'POST',
    url: '/api/contact',
    originalUrl: '/api/contact',
    headers: {},
    id: 'r1',
  };
  const host = {
    switchToHttp: () => ({ getResponse: () => res, getRequest: () => req }),
  } as unknown as ArgumentsHost;
  new AllExceptionsFilter().catch(exception, host);
  return { status, body };
}

/** The shape body-parser (via http-errors) throws before Nest sees the request. */
function bodyParserError(status: number, type: string, message: string) {
  return Object.assign(new Error(message), { status, statusCode: status, expose: true, type });
}

describe('AllExceptionsFilter', () => {
  it('answers 413, not 500, when the request body is over the size limit', () => {
    const { status, body } = run(
      bodyParserError(413, 'entity.too.large', 'request entity too large'),
    );
    expect(status).toBe(413);
    expect(body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('answers 400 for a body that is not valid JSON', () => {
    const { status, body } = run(
      bodyParserError(400, 'entity.parse.failed', 'Unexpected end of JSON input'),
    );
    expect(status).toBe(400);
    expect(body.code).toBe('BAD_REQUEST');
  });

  it('answers 415 for an unsupported charset', () => {
    expect(run(bodyParserError(415, 'charset.unsupported', 'unsupported charset "X"')).status).toBe(
      415,
    );
  });

  it('never echoes a client error message it did not write', () => {
    const { body } = run(
      bodyParserError(400, 'entity.parse.failed', 'Unexpected token < in JSON at position 0'),
    );
    expect(JSON.stringify(body)).not.toContain('Unexpected token');
  });

  it('still answers 500 for an unknown error, even one carrying a 4xx status but not marked safe to expose', () => {
    const err = Object.assign(new Error('db exploded'), { status: 400 });
    const { status, body } = run(err);
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain('db exploded');
  });

  it('keeps HttpException handling unchanged', () => {
    const { status, body } = run(
      new BadRequestException({ code: 'PROMO_CODES_DISABLED', message: 'off' }),
    );
    expect(status).toBe(400);
    expect(body.code).toBe('PROMO_CODES_DISABLED');
  });
});
