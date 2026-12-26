import { ApiError, createApiClient } from '@optex/api-client';

/**
 * The client's time limit covers a request from the session token to the last
 * byte of the answer. It used to stop at the headers, so an answer that stalled
 * halfway left a page loading for ever.
 */
describe('@optex/api-client time limit', () => {
  const TIMED_OUT = 'The request timed out. Please check your connection and try again.';

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  /** Answers with headers at once and a body that never ends, as `fetch` does. */
  function stallingBody(_url: unknown, init?: RequestInit): Promise<Response> {
    const body = new ReadableStream({
      start(stream) {
        stream.enqueue(new TextEncoder().encode('{"id":'));
        init?.signal?.addEventListener('abort', () => stream.error(new Error('aborted')));
      },
    });
    return Promise.resolve(new Response(body, { status: 200 }));
  }

  /** Never answers at all. */
  function silent(_url: unknown, init?: RequestInit): Promise<Response> {
    return new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
  }

  async function outcomeAfter(ms: number, call: Promise<unknown>): Promise<string> {
    let outcome = 'waiting';
    call.then(
      () => (outcome = 'answered'),
      (err: Error) => (outcome = err.message),
    );
    await jest.advanceTimersByTimeAsync(ms);
    return outcome;
  }

  const client = (fetch: unknown, getAccessToken?: () => Promise<string | null>) =>
    createApiClient({
      baseUrl: 'http://api.test',
      fetch: fetch as typeof globalThis.fetch,
      ...(getAccessToken ? { getAccessToken } : {}),
    });

  it.each([
    ['no answer', () => client(silent)],
    ['an answer that stops halfway', () => client(stallingBody)],
    ['a session refresh that hangs', () => client(silent, () => new Promise(() => {}))],
  ])('gives up after 20 seconds on %s', async (_what, make) => {
    const call = make().cart.get();
    call.catch(() => {});
    expect(await outcomeAfter(19_000, call)).toBe('waiting');
    expect(await outcomeAfter(2_000, call)).toBe(TIMED_OUT);
  });

  it('gives a file two minutes', async () => {
    const file = new Blob(['x'], { type: 'image/jpeg' });
    const call = client(silent).prescriptions.upload(file as File);
    call.catch(() => {});
    expect(await outcomeAfter(110_000, call)).toBe('waiting');
    expect(await outcomeAfter(11_000, call)).toBe(TIMED_OUT);
  });

  it("keeps the server's own refusal", async () => {
    const refusal = { code: 'CART_EMPTY', message: 'Your cart is empty.' };
    const call = client(() =>
      Promise.resolve(new Response(JSON.stringify(refusal), { status: 409 })),
    ).cart.get();
    await expect(call).rejects.toBeInstanceOf(ApiError);
    await expect(call).rejects.toMatchObject(refusal);
  });
});
