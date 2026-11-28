/** Redeems an owner-issued gift against the recipient's signed Sync identity. */

import type { Status } from "./accounts";
import type { Caller } from "./auth";
import { sha256, toBase64Url, utf8 } from "./bytes";
import type { Env } from "./env";
import { HttpError, noContent, parseJson } from "./http";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const redeemGift = async (env: Env, caller: Caller, body: Uint8Array): Promise<Response> => {
  const { token } = parseJson(body);
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) throw new HttpError(400, "bad_request");
  const tokenHash = toBase64Url(await sha256(utf8(token)));
  const now = Date.now();

  // The trigger grants access atomically. A previous Stripe relationship is
  // excluded so billing, refund or dispute events can't interfere with the gift.
  const claim = await env.DB.prepare(
    `UPDATE supporter_gifts SET redeemed_by = ?2, redeemed_at = ?3
     WHERE token_hash = ?1 AND expires_at > ?3 AND redeemed_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM accounts WHERE account_id = ?2 AND (
           status <> 'lapsed' OR stripe_subscription_id IS NOT NULL OR stripe_customer_id IS NOT NULL
         )
       )
     RETURNING 1 AS claimed`
  ).bind(tokenHash, caller.accountId, now).first<{ claimed: number }>();
  if (claim) return noContent();

  // Only a live link can be acknowledged, and only while its original account
  // still has the entitlement. This read never restores a deleted or rotated account.
  const gift = await env.DB.prepare(
    `SELECT g.redeemed_by, a.status, a.stripe_subscription_id, a.stripe_customer_id
     FROM supporter_gifts g LEFT JOIN accounts a ON a.account_id = ?2
     WHERE g.token_hash = ?1 AND g.expires_at > ?3`
  ).bind(tokenHash, caller.accountId, Date.now()).first<{
    redeemed_by: string | null;
    status: Status | null;
    stripe_subscription_id: string | null;
    stripe_customer_id: string | null;
  }>();

  if (gift?.redeemed_by === caller.accountId && gift.status === "lifetime") return noContent();
  if (gift?.redeemed_by === null) {
    if (gift.status && gift.status !== "lapsed") throw new HttpError(409, "already_supporter");
    if (gift.stripe_subscription_id !== null || gift.stripe_customer_id !== null) {
      throw new HttpError(409, "gift_account_ineligible");
    }
  }
  throw new HttpError(404, "gift_unavailable");
};
