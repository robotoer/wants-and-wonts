/** Stripe mocking and webhook signing helpers for Worker tests. */

import { vi } from "vitest";
import { concat, toHex, utf8 } from "../../src/bytes";
import { newId } from "./devices";

export type StripeCall = { method: string; path: string; params: URLSearchParams; headers: Headers };

/**
 * Replaces fetch() for api.stripe.com. `handlers` map "METHOD /path" (prefix match)
 * to a JSON response. Every call is recorded. Anything else fails the test.
 */
export const mockStripe = (handlers: Record<string, (call: StripeCall) => unknown>) => {
  const calls: StripeCall[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init);
    const url = new URL(request.url);
    if (url.hostname !== "api.stripe.com") throw new Error(`Unexpected fetch to ${url.hostname}`);
    const body = request.method === "GET" ? url.search.slice(1) : new TextDecoder().decode(await request.arrayBuffer());
    const call: StripeCall = { method: request.method, path: url.pathname, params: new URLSearchParams(body), headers: request.headers };
    calls.push(call);
    const key = Object.keys(handlers)
      .filter((k) => `${call.method} ${call.path}`.startsWith(k))
      .sort((a, b) => b.length - a.length)[0];
    if (!key) return new Response(JSON.stringify({ error: { message: "not mocked" } }), { status: 404 });
    return new Response(JSON.stringify(handlers[key]!(call)), { headers: { "content-type": "application/json" } });
  });
  return calls;
};

export const WEBHOOK_SECRET = "whsec_test_fake";

/** Builds a webhook request signed the way Stripe signs them. */
export const webhookRequest = async (event: object, options: { secret?: string; ts?: number } = {}) => {
  const payload = JSON.stringify(event);
  const ts = options.ts ?? Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey(
    "raw",
    utf8(options.secret ?? WEBHOOK_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = toHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, concat(utf8(`${ts}.`), utf8(payload)))));
  return new Request("https://sync.test/v1/stripe/webhook", {
    method: "POST",
    headers: { "stripe-signature": `t=${ts},v1=${signature}`, "content-type": "application/json" },
    body: payload,
  });
};

/** A Stripe subscription object in the shape of API version 2025-03-31.basil. */
export const subscription = (
  over: Partial<{ id: string; status: string; customer: string; account_id: string; lookup_key: string; period_end: number; canceled_at: number; ended_at: number; cancel_at_period_end: boolean }> = {}
) => ({
  id: over.id ?? "sub_test_1",
  object: "subscription",
  status: over.status ?? "active",
  customer: over.customer ?? "cus_test_1",
  metadata: over.account_id ? { account_id: over.account_id, plan: over.lookup_key ?? "supporter_12_yearly" } : {},
  canceled_at: over.canceled_at ?? null,
  ended_at: over.ended_at ?? null,
  cancel_at_period_end: over.cancel_at_period_end ?? false,
  items: {
    data: [
      {
        current_period_end: over.period_end ?? Math.floor(Date.now() / 1000) + 365 * 24 * 3600,
        price: { id: "price_test_12", lookup_key: over.lookup_key ?? "supporter_12_yearly" },
      },
    ],
  },
});

export const event = (type: string, object: object, id = `evt_${newId()}`) => ({
  id,
  object: "event",
  type,
  api_version: "2025-03-31.basil",
  data: { object },
});
