/** The Worker's settings. Keep in step with `cloudflare.config.ts`. */
interface Env {
  API_SERVER_URL: string;
  /** Missing until the API server has the same value. */
  API_GATEWAY_SECRET?: string;
}
