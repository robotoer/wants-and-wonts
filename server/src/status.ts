/**
 * GET /v1/status: which features this deployment has switched on, as true/false
 * only. It answers "is the coach (or push, or billing) set up here?" without
 * reading the Cloudflare dashboard, and the production checks
 * (.github/workflows/prod-checks.yml) compare it with what's expected.
 *
 * Never a key, an id, a count or anything about an account: only whether each
 * setting is present.
 */

import { type Env } from "./env";
import { parseServiceAccount } from "./fcm";
import { json } from "./http";
import { pushConfigured } from "./webpush";

export type Status = {
  coach: { enabled: boolean; keySet: boolean };
  webPush: boolean;
  fcm: boolean;
  billing: { keySet: boolean; webhookSet: boolean; mode: "live" | "test" | null };
  metrics: boolean;
};

const stripeMode = (key: string | undefined): Status["billing"]["mode"] => {
  if (!key) return null;
  return /^(rk|sk)_live_/.test(key) ? "live" : "test";
};

export const statusOf = (env: Env): Status => ({
  coach: { enabled: env.COACH_ENABLED === "true", keySet: Boolean(env.OPENROUTER_API_KEY) },
  webPush: pushConfigured(env),
  fcm: parseServiceAccount(env.FCM_SERVICE_ACCOUNT) !== null,
  billing: {
    keySet: Boolean(env.STRIPE_SECRET_KEY),
    webhookSet: Boolean(env.STRIPE_WEBHOOK_SECRET),
    mode: stripeMode(env.STRIPE_SECRET_KEY),
  },
  metrics: Boolean(env.METRICS),
});

/** Cached for a minute: it changes only when a setting or secret does. */
export const getStatus = (env: Env): Response =>
  json(statusOf(env), 200, { "cache-control": "public, max-age=60" });
