import { bindings, defineConfig, defineWorker } from 'cf/config';

export default defineConfig({
  worker: defineWorker({
    name: 'optex-web',
    entrypoint: './worker/index.ts',
    compatibilityDate: '2026-12-24',
    // Pages rendered on the server call the API by its public address. Without
    // this, one Worker cannot reach another on the same workers.dev account.
    compatibilityFlags: ['global_fetch_strictly_public'],
    observability: { enabled: true },
    assets: {
      htmlHandling: 'none',
      notFoundHandling: 'none',
      // Files listed with `!` are served without running the Worker, so they do
      // not count against the free plan's 100,000 requests a day.
      runWorkerFirst: [
        '/*',
        '!/_next/static/*',
        '!/*/_next/static/*',
        '!/images/*',
        '!/products/*',
        '!/seed/*',
        '!/mediapipe/*',
        '!/icon-*.png',
      ],
    },
    env: {
      ASSETS: bindings.assets(),
      API: bindings.worker({ worker: 'optex-api' }),
    },
  }),
});
