import { afterEach, describe, expect, it, vi } from "vitest";
import { rotationMessage } from "../src/accounts";
import { sha256, toBase64Url, utf8 } from "../src/bytes";
import { runDailyPurge } from "../src/cron";
import { Device, accountRow, createMenu, env, mockStripe, seedAccount, supporter, unsigned } from "./helpers";

afterEach(() => vi.restoreAllMocks());

const path = "/v1/gift/redeem";
const newToken = () => toBase64Url(crypto.getRandomValues(new Uint8Array(32)));

const issueGift = async (expiresAt = Date.now() + 60_000) => {
  const token = newToken();
  const hash = toBase64Url(await sha256(utf8(token)));
  await env.DB.prepare("INSERT INTO supporter_gifts (token_hash, created_at, expires_at) VALUES (?, ?, ?)")
    .bind(hash, expiresAt - 120_000, expiresAt).run();
  return { token, hash };
};

const redeem = (device: Device, token: string) => device.fetch("POST", path, { body: { token } });
const giftRow = (hash: string) =>
  env.DB.prepare("SELECT redeemed_by, redeemed_at FROM supporter_gifts WHERE token_hash = ?")
    .bind(hash).first<{ redeemed_by: string | null; redeemed_at: number | null }>();

describe("SY-94: POST /v1/gift/redeem", () => {
  it("grants writable lifetime status on a new Sync identity without Stripe", async () => {
    const device = await Device.create();
    const { token, hash } = await issueGift();
    const stripeCalls = mockStripe({});

    expect(await accountRow(device.accountId)).toBeNull();
    const response = await redeem(device, token);
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await accountRow(device.accountId)).toMatchObject({
      status: "lifetime", plan: null, stripe_customer_id: null, stripe_subscription_id: null,
    });
    expect(await giftRow(hash)).toMatchObject({ redeemed_by: device.accountId, redeemed_at: expect.any(Number) });
    expect(await giftRow(token)).toBeNull();
    const status = await device.fetch("GET", "/v1/account");
    expect(await status.json()).toMatchObject({ status: "lifetime", readOnly: false, renewsAt: null });
    expect((await createMenu(device)).response.status).toBe(200);
    expect(stripeCalls).toEqual([]);
  });

  it("rejects unsigned, malformed, unknown and expired gifts without granting access", async () => {
    const device = await Device.create();
    const expired = await issueGift(Date.now() - 1);
    const live = await issueGift();

    const unsignedClaim = await unsigned("POST", path, { body: JSON.stringify({ token: live.token }) });
    expect(unsignedClaim.status).toBe(401);
    expect((await redeem(device, "/malformed+")).status).toBe(400);
    for (const secret of [expired.token, newToken()]) {
      const response = await redeem(device, secret);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "gift_unavailable" });
    }
    expect(await giftRow(expired.hash)).toMatchObject({ redeemed_by: null, redeemed_at: null });
    expect(await giftRow(live.hash)).toMatchObject({ redeemed_by: null, redeemed_at: null });
    expect(await accountRow(device.accountId)).toBeNull();
  });

  it("grants one concurrent claimant and acknowledges retries to the same account", async () => {
    const devices = await Promise.all([Device.create(), Device.create()]);
    const { token, hash } = await issueGift();
    const outcomes = await Promise.all(devices.map((device) => redeem(device, token)));
    expect(outcomes.map((response) => response.status).sort()).toEqual([204, 404]);

    const winnerIndex = outcomes.findIndex((response) => response.status === 204);
    const winner = devices[winnerIndex]!;
    const other = devices[1 - winnerIndex]!;
    const beforeRetry = await giftRow(hash);
    expect(beforeRetry?.redeemed_by).toBe(winner.accountId);
    expect((await redeem(winner, token)).status).toBe(204);
    expect(await giftRow(hash)).toEqual(beforeRetry);
    expect((await redeem(other, token)).status).toBe(404);
    expect(await accountRow(other.accountId)).toBeNull();
  });

  it.each(["active", "past_due", "lifetime"] as const)("leaves the gift unused for a %s supporter", async (status) => {
    const device = await supporter(status);
    const { token, hash } = await issueGift();
    const response = await redeem(device, token);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "already_supporter" });
    expect(await giftRow(hash)).toMatchObject({ redeemed_by: null, redeemed_at: null });
    expect(await accountRow(device.accountId)).toMatchObject({ status });
  });

  it.each(["stripe_subscription_id", "stripe_customer_id"] as const)("refuses a lapsed account with a %s", async (field) => {
    const device = await Device.create();
    await seedAccount(device.accountId, "lapsed", { [field]: "test_billing_id" });
    const { token, hash } = await issueGift();
    const response = await redeem(device, token);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "gift_account_ineligible" });
    expect(await giftRow(hash)).toMatchObject({ redeemed_by: null, redeemed_at: null });
    expect(await accountRow(device.accountId)).toMatchObject({ status: "lapsed", [field]: "test_billing_id" });
  });

  it("retains the account's encrypted menus and counters when restoring a non-Stripe lapsed account", async () => {
    const device = await supporter();
    const menu = await createMenu(device);
    const before = await accountRow(device.accountId);
    await env.DB.prepare("UPDATE accounts SET status = 'lapsed', lapsed_at = ? WHERE account_id = ?")
      .bind(Date.now(), device.accountId).run();

    const { token } = await issueGift();
    expect((await redeem(device, token)).status).toBe(204);
    expect(await accountRow(device.accountId)).toMatchObject({
      status: "lifetime", plan: null, lapsed_at: null, created_at: before?.created_at,
      seq: before?.seq, purged_seq: before?.purged_seq,
    });
    const saved = await env.DB.prepare("SELECT menu_id FROM menus WHERE account_id = ?")
      .bind(device.accountId).first<{ menu_id: string }>();
    expect(saved?.menu_id).toBe(menu.id);
  });

  it("does not restore a deleted account when its original gift is replayed", async () => {
    const device = await Device.create();
    const { token, hash } = await issueGift();
    expect((await redeem(device, token)).status).toBe(204);
    expect((await device.fetch("DELETE", "/v1/account")).status).toBe(204);
    expect((await redeem(device, token)).status).toBe(404);
    expect(await accountRow(device.accountId)).toBeNull();
    expect(await giftRow(hash)).toMatchObject({ redeemed_by: device.accountId });
  });

  it("keeps gifted status on code rotation without allowing another claim", async () => {
    const [oldDevice, newDevice] = await Promise.all([Device.create(), Device.create()]);
    const { token } = await issueGift();
    expect((await redeem(oldDevice, token)).status).toBe(204);

    const ts = Math.floor(Date.now() / 1000);
    const proof = await newDevice.signBytes(utf8(rotationMessage(oldDevice.accountId, newDevice.accountId, ts)));
    const rotated = await oldDevice.fetch("POST", "/v1/account/rotate", {
      body: { key: toBase64Url(newDevice.publicKey), proof: toBase64Url(proof) }, ts,
    });
    expect(rotated.status).toBe(200);
    expect(await accountRow(newDevice.accountId)).toMatchObject({ status: "lifetime", plan: null });
    expect((await redeem(oldDevice, token)).status).toBe(404);
    expect(await accountRow(oldDevice.accountId)).toBeNull();
  });

  it("rolls a failed grant back without consuming the gift", async () => {
    const device = await Device.create();
    const { token, hash } = await issueGift();
    // Device ids are base64url. The trigger forces the account write to fail.
    await env.DB.prepare(`CREATE TRIGGER test_reject_gift_grant BEFORE INSERT ON accounts
      WHEN NEW.account_id = '${device.accountId}' BEGIN SELECT RAISE(ABORT, 'test gift failure'); END`).run();
    try {
      expect((await redeem(device, token)).status).toBe(500);
      expect(await accountRow(device.accountId)).toBeNull();
      expect(await giftRow(hash)).toMatchObject({ redeemed_by: null, redeemed_at: null });
    } finally {
      await env.DB.prepare("DROP TRIGGER test_reject_gift_grant").run();
    }
    expect((await redeem(device, token)).status).toBe(204);
  });
});

it("purges expired gift records, including used ones, without undoing lifetime status", async () => {
  const device = await Device.create();
  const expiresAt = Date.now() + 60_000;
  const used = await issueGift(expiresAt);
  const unused = await issueGift(expiresAt);
  const unexpired = await issueGift(expiresAt + 1);
  expect((await redeem(device, used.token)).status).toBe(204);

  await runDailyPurge(env, expiresAt);
  expect(await giftRow(used.hash)).toBeNull();
  expect(await giftRow(unused.hash)).toBeNull();
  expect(await giftRow(unexpired.hash)).not.toBeNull();
  expect(await accountRow(device.accountId)).toMatchObject({ status: "lifetime" });
});
