import handler from 'vinext/server/fetch-handler';

// Keeps any classes the page cache needs exported from the Worker.
export * from 'vinext/server/fetch-handler';

interface Env {
  API?: { fetch(request: Request): Promise<Response> };
}

/**
 * Sends `/api/*` straight to the API Worker and everything else to the app.
 *
 * On other hosts the `rewrites()` entry in next.config does this over the public
 * internet. Here the direct link keeps the visitor's own address on the request
 * (the API's rate limits need it) and skips a second trip through the network.
 */
export default {
  fetch(request: Request, env: Env, ctx: unknown): Response | Promise<Response> {
    const { pathname } = new URL(request.url);
    if (env.API && pathname.startsWith('/api/')) return env.API.fetch(request);
    return handler.fetch(request, env, ctx);
  },
};
