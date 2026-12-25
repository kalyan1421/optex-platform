import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

/** Where the API really runs. Clients never use this address directly. */
const API_SERVER_URL = 'https://optex-api.onrender.com';

export default defineConfig(({ mode }) => ({
  worker: {
    name: 'optex-api',
    entrypoint,
    compatibilityDate: '2026-12-24',
    observability: { enabled: true },
    // Every 10 minutes, inside Render's 15-minute sleep limit. Running all month
    // uses up to 744 of the 750 free hours, which are shared by every free
    // service in the Render workspace: this must be the only one.
    triggers: [triggers.scheduled({ schedule: '*/10 * * * *' })],
    env: {
      API_SERVER_URL: bindings.text(
        mode === 'development' ? 'http://localhost:1111' : API_SERVER_URL,
      ),
      // API_GATEWAY_SECRET is set by hand once the API server has the same value
      // (docs/CLOUDFLARE.md). Declaring it here would block deploys until then.
    },
  },
}));
