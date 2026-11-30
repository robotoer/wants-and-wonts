/**
 * Request counters in Workers Analytics Engine: one data point per API request,
 * so failures the app can't see (a coach call OpenRouter refused, a push service
 * that's down, a Stripe error) show up as numbers.
 *
 * Each point holds only the route's pattern, the status, the error code and the
 * Cloudflare data centre, plus how long the request took. Never an account, a
 * box, a member, an IP address, a path with ids in it, a header or a body
 * (SY-44). Without the binding nothing is written: it's off until Analytics
 * Engine is enabled on the Cloudflare account, then add to each environment in
 * wrangler.toml:
 *   [[env.production.analytics_engine_datasets]]
 *   binding = "METRICS"
 *   dataset = "wantsandwonts_requests"
 * and set "metrics": true in .github/prod-expectations.json.
 *
 * Read them with the SQL API, e.g.
 *   SELECT blob1 AS route, double1 AS status, blob2 AS code, SUM(_sample_interval) AS requests
 *   FROM wantsandwonts_requests WHERE timestamp > NOW() - INTERVAL '1' DAY
 *   GROUP BY route, status, code ORDER BY requests DESC
 */

import { type Env } from "./env";

export type RequestPoint = {
  /** The route's pattern, like "POST /v1/coach" (never the concrete path). */
  route: string;
  status: number;
  /** The error code (`coach_failed`, `not_found`…), or "" for a success. */
  code: string;
  /** How long the request took, in milliseconds. */
  ms: number;
  /** The Cloudflare data centre (request.cf.colo), or "". */
  colo: string;
};

export const recordRequest = (env: Env, point: RequestPoint): void => {
  try {
    env.METRICS?.writeDataPoint({
      indexes: [point.route],
      blobs: [point.route, point.code, point.colo],
      doubles: [point.status, Math.round(point.ms)],
    });
  } catch {
    // Counting must never break a request.
  }
};
