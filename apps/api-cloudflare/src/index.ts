/**
 * The public front door of the API: `optex-api` on Cloudflare, free plan.
 *
 *   website, admin, mobile app -> this Worker -> the API server (Render)
 *
 * The API itself (NestJS, image processing, PDFs, in-process schedules) needs far
 * more than the 10 ms of processing a free Worker gets per request, so it runs on
 * a free server elsewhere. Every client uses THIS address. Moving the server
 * later means changing `API_SERVER_URL`, not rebuilding the mobile app.
 */
export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname !== '/api' && !pathname.startsWith('/api/')) {
      return Response.json({ statusCode: 404, message: 'Not found' }, { status: 404 });
    }

    let response: Response;
    try {
      response = await fetch(toServerRequest(request, env), { redirect: 'manual' });
    } catch (error) {
      console.error('[api] server unreachable', error);
      return unavailable();
    }

    // Render itself answered, not the API: the free server is asleep or refused
    // to wake. Its reply has no JSON body, which clients would show as a crash.
    const refusedByHost = response.headers.get('x-render-routing');
    if (refusedByHost && !response.ok) {
      console.error('[api] server not running', response.status, refusedByHost);
      await response.body?.cancel();
      return unavailable();
    }
    return response;
  },

  /** Keeps the free server awake: it sleeps after 15 minutes without a request. */
  async scheduled(_controller, env) {
    const response = await fetch(new URL('/api/health', env.API_SERVER_URL));
    await response.body?.cancel();
    if (!response.ok) throw new Error(`API keep-awake check answered ${response.status}`);
  },
} satisfies ExportedHandler<Env>;

/**
 * Copies a request for the API server and states who the visitor is.
 *
 * `CF-Connecting-IP` is set by Cloudflare and cannot be sent by a visitor. The
 * API server also has a public address of its own, where anyone could send these
 * headers, so it believes `X-Optex-Client-IP` only together with the shared
 * secret (`clientIp` in user-aware-throttler.guard.ts). Both are always
 * overwritten or removed here, whatever the visitor sent.
 */
function toServerRequest(request: Request, env: Env): Request {
  const url = new URL(request.url);
  const server = new URL(env.API_SERVER_URL);
  const forwarded = new Request(new URL(url.pathname + url.search, server), request);

  forwarded.headers.delete('x-optex-gateway');
  forwarded.headers.delete('x-optex-client-ip');
  const ip = request.headers.get('cf-connecting-ip');
  if (ip && env.API_GATEWAY_SECRET) {
    forwarded.headers.set('x-optex-gateway', env.API_GATEWAY_SECRET);
    forwarded.headers.set('x-optex-client-ip', ip);
  }
  return forwarded;
}

function unavailable(): Response {
  return Response.json(
    { statusCode: 503, message: 'Service temporarily unavailable. Please try again shortly.' },
    { status: 503, headers: { 'retry-after': '30' } },
  );
}
