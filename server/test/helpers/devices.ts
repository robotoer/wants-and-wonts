/**
 * Device & box test helpers. `Device` signs requests exactly as the app does (SY-6),
 * and `BoxDevice` signs live-sharing box requests (notifications.md §7a).
 */

import { env } from "cloudflare:workers";
import { PROTOCOL, canonicalBoxRequest, canonicalRequest } from "../../src/auth";
import { sha256, toBase64Url, utf8 } from "../../src/bytes";
import { handleRequest } from "../../src/index";
import type { Env } from "../../src/env";

export { env, PROTOCOL };

const toBody = (body: Uint8Array | string | object | undefined): Uint8Array => {
  if (body === undefined) return new Uint8Array();
  if (body instanceof Uint8Array) return body;
  return utf8(typeof body === "string" ? body : JSON.stringify(body));
};

export const newId = () => toBase64Url(crypto.getRandomValues(new Uint8Array(16)));

/** Calls the Worker's request handler directly, in this isolate. */
export const call = (request: Request) => handleRequest(request, env);

export const unsigned = (method: string, path: string, init: RequestInit = {}) =>
  call(new Request(`https://sync.test${path}`, { method, ...init }));

export class Device {
  private constructor(
    readonly keys: CryptoKeyPair,
    readonly publicKey: Uint8Array,
    readonly accountId: string
  ) {}

  static async create(): Promise<Device> {
    const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const publicKey = new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer);
    const accountId = toBase64Url((await sha256(publicKey)).slice(0, 16));
    return new Device(keys, publicKey, accountId);
  }

  async signBytes(message: Uint8Array): Promise<Uint8Array> {
    return new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, this.keys.privateKey, message));
  }

  async authorization(method: string, pathAndQuery: string, body: Uint8Array, ts = Math.floor(Date.now() / 1000)) {
    const message = canonicalRequest(method, pathAndQuery, ts, toBase64Url(await sha256(body)));
    const sig = toBase64Url(await this.signBytes(utf8(message)));
    return `MenuSync v1 account=${this.accountId}, key=${toBase64Url(this.publicKey)}, ts=${ts}, sig=${sig}`;
  }

  /** Sends a signed request to the Worker. */
  async fetch(
    method: string,
    pathAndQuery: string,
    options: { body?: Uint8Array | string | object; headers?: Record<string, string>; ts?: number; env?: Env } = {}
  ): Promise<Response> {
    const body = toBody(options.body);
    const headers = new Headers(options.headers);
    headers.set("authorization", await this.authorization(method, pathAndQuery, body, options.ts));
    const request = new Request(`https://sync.test${pathAndQuery}`, { method, headers, body: body.length ? body : undefined });
    return options.env ? handleRequest(request, options.env) : call(request);
  }
}

/**
 * A device's box key (NT-12): its own Ed25519 key pair, separate from any sync
 * code. Signs every member request with `Authorization: MenuBox v1 ...`.
 */
export class BoxDevice {
  private constructor(
    readonly keys: CryptoKeyPair,
    readonly publicKey: Uint8Array,
    /** base64url(first 16 bytes of SHA-256(public key)). */
    readonly memberId: string
  ) {}

  static async create(): Promise<BoxDevice> {
    const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const publicKey = new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer);
    const memberId = toBase64Url((await sha256(publicKey)).slice(0, 16));
    return new BoxDevice(keys, publicKey, memberId);
  }

  get key(): string {
    return toBase64Url(this.publicKey);
  }

  async authorization(
    method: string,
    pathAndQuery: string,
    boxId: string,
    body: Uint8Array,
    ts = Math.floor(Date.now() / 1000)
  ) {
    const message = canonicalBoxRequest(method, pathAndQuery, ts, toBase64Url(await sha256(body)));
    const sig = toBase64Url(new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, this.keys.privateKey, utf8(message))));
    return `MenuBox v1 box=${boxId}, key=${this.key}, ts=${ts}, sig=${sig}`;
  }

  /** Sends a signed request; the box is the one in the path unless `boxId` says otherwise. */
  async fetch(
    method: string,
    pathAndQuery: string,
    options: {
      body?: Uint8Array | string | object;
      headers?: Record<string, string>;
      ts?: number;
      boxId?: string;
      env?: Env;
      /** Collects work left running after the response (createExecutionContext). */
      ctx?: Pick<ExecutionContext, "waitUntil">;
    } = {}
  ): Promise<Response> {
    const body = toBody(options.body);
    const boxId = options.boxId ?? pathAndQuery.match(/^\/v1\/boxes\/([^/?]+)/)?.[1] ?? "";
    const headers = new Headers(options.headers);
    headers.set("authorization", await this.authorization(method, pathAndQuery, boxId, body, options.ts));
    const request = new Request(`https://sync.test${pathAndQuery}`, { method, headers, body: body.length ? body : undefined });
    return handleRequest(request, options.env ?? env, options.ctx);
  }

  /**
   * Joins with the box's join secret J (unsigned, NT-12). Joins are limited per
   * IP (NT-52), so each comes from a random test address unless `ip` is given.
   */
  join(boxId: string, join: Uint8Array, ip = `10.${crypto.getRandomValues(new Uint8Array(3)).join(".")}`) {
    return call(
      new Request(`https://sync.test/v1/boxes/${boxId}/members`, {
        method: "POST",
        headers: { "cf-connecting-ip": ip },
        body: JSON.stringify({ key: this.key, join: toBase64Url(join) }),
      })
    );
  }

  /** PUT this device's copy. */
  putCopy(
    boxId: string,
    ciphertext: Uint8Array,
    precondition: { version?: number } = {},
    headers: Record<string, string> = {},
    options: { env?: Env; ctx?: Pick<ExecutionContext, "waitUntil"> } = {}
  ) {
    return this.fetch("PUT", `/v1/boxes/${boxId}/copies/${this.memberId}`, {
      ...options,
      body: ciphertext,
      headers: {
        ...(precondition.version === undefined ? { "if-none-match": "*" } : { "if-match": `"${precondition.version}"` }),
        "content-type": "application/octet-stream",
        ...headers,
      },
    });
  }
}

/** A supporter shares a conversation live (NT-10): a new box, with its host device. */
export const shareLive = async (account: Device, options: { boxId?: string; join?: Uint8Array; host?: BoxDevice } = {}) => {
  const boxId = options.boxId ?? newId();
  const join = options.join ?? crypto.getRandomValues(new Uint8Array(32));
  const host = options.host ?? (await BoxDevice.create());
  const response = await account.fetch("POST", "/v1/boxes", {
    body: { boxId, joinHash: toBase64Url(await sha256(join)), hostKey: host.key },
  });
  return { boxId, join, host, response };
};

/** A fake encrypted record: random bytes, optionally starting with a marker. */
export const record = (size = 200, marker?: string): Uint8Array => {
  const bytes = new Uint8Array(size);
  // getRandomValues fills at most 64 KiB per call.
  for (let offset = 0; offset < size; offset += 65536) {
    crypto.getRandomValues(bytes.subarray(offset, Math.min(size, offset + 65536)));
  }
  if (marker) bytes.set(utf8(marker).slice(0, size));
  return bytes;
};

/** Creates an account row directly, as a completed checkout would. */
export const seedAccount = async (
  accountId: string,
  status: "active" | "past_due" | "lifetime" | "lapsed" = "active",
  extra: Partial<{
    plan: string;
    stripe_customer_id: string;
    stripe_subscription_id: string;
    lapsed_at: number;
    paid_through: number;
  }> = {}
) => {
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO accounts (account_id, status, plan, stripe_customer_id, stripe_subscription_id, paid_through,
       lapsed_at, created_at, updated_at, seq, purged_seq)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`
  )
    .bind(
      accountId,
      status,
      extra.plan ?? (status === "lifetime" ? "supporter_30_lifetime" : "supporter_12_yearly"),
      extra.stripe_customer_id ?? null,
      extra.stripe_subscription_id ?? null,
      extra.paid_through ?? null,
      extra.lapsed_at ?? (status === "lapsed" ? now : null),
      now,
      now
    )
    .run();
};

export const accountRow = (accountId: string) =>
  env.DB.prepare("SELECT * FROM accounts WHERE account_id = ?").bind(accountId).first<Record<string, unknown>>();

/** Creates a supporter device with an account. */
export const supporter = async (status: Parameters<typeof seedAccount>[1] = "active") => {
  const device = await Device.create();
  await seedAccount(device.accountId, status);
  return device;
};

/** PUT a new menu; returns its id and the server's reply. */
export const createMenu = async (device: Device, ciphertext = record()) => {
  const id = newId();
  const response = await device.fetch("PUT", `/v1/menus/${id}`, { body: ciphertext, headers: { "if-none-match": "*" } });
  return { id, response, body: (await response.json()) as { version: number; seq: number } };
};
