import { defineConfig } from 'vite';
import vinext from 'vinext';
import { cloudflare } from '@cloudflare/vite-plugin';
import { staticAssetsAdapter } from '@vinext/cloudflare/cache/static-assets-adapter';

export default defineConfig({
  plugins: [
    vinext({
      // A free Worker gets 10 ms of processing per request and building a page
      // takes more, so public pages are built here and served as files. They show
      // the catalogue as it was at the last build: rebuild to refresh them.
      prerender: true,
      cache: { cdn: staticAssetsAdapter() },
    }),
    cloudflare({
      viteEnvironment: {
        name: 'rsc',
        childEnvironments: ['ssr'],
      },
    }),
  ],
});
