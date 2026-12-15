/** Web push (RFC 8291 / VAPID) test helpers (notifications.md §7b). */

import { env } from "cloudflare:workers";
import { vi } from "vitest";
import { concat, fromBase64Url, toBase64Url } from "../../src/bytes";
import type { Env } from "../../src/env";
import { deriveKeys, ecdh } from "../../src/webpush";
import { newId } from "./devices";

/** A fresh VAPID key pair in the secrets' format: 65-byte public point and 32-byte d, base64url. */
export const vapidKeys = async () => {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  const publicKey = concat(new Uint8Array([0x04]), fromBase64Url(jwk.x!)!, fromBase64Url(jwk.y!)!);
  return { publicKey: toBase64Url(publicKey), privateKey: jwk.d!, verifyKey: pair.publicKey };
};

export const VAPID = await vapidKeys();
export const VAPID_SUBJECT = "mailto:push@wantsandwonts.example";

/** The test Worker's bindings with push turned on. */
export const PUSH_ENV: Env = {
  ...env,
  VAPID_PUBLIC_KEY: VAPID.publicKey,
  VAPID_PRIVATE_KEY: VAPID.privateKey,
  VAPID_SUBJECT,
};

/**
 * A browser's push subscription (what `PushManager.subscribe` gives the app):
 * its endpoint on a push service, its P-256 key pair and auth secret. It can
 * decrypt what's pushed to it, as the browser would (RFC 8291).
 */
export class PushBrowser {
  private constructor(
    readonly endpoint: string,
    readonly keys: CryptoKeyPair,
    readonly publicKey: Uint8Array,
    readonly authSecret: Uint8Array
  ) {}

  static async create(host = "fcm.googleapis.com"): Promise<PushBrowser> {
    const keys = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    const publicKey = new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer);
    return new PushBrowser(`https://${host}/fcm/send/${newId()}${newId()}`, keys, publicKey, crypto.getRandomValues(new Uint8Array(16)));
  }

  /** The body of POST /v1/boxes/:id/subscriptions. */
  get subscription() {
    return { endpoint: this.endpoint, p256dh: toBase64Url(this.publicKey), auth: toBase64Url(this.authSecret) };
  }

  /** Decrypts an `aes128gcm` body (RFC 8188 header, one record) to its plaintext. */
  async decrypt(body: Uint8Array): Promise<string> {
    const salt = body.slice(0, 16);
    const rs = new DataView(body.buffer, body.byteOffset).getUint32(16);
    const idlen = body[20]!;
    const senderKey = body.slice(21, 21 + idlen);
    const record = body.slice(21 + idlen);
    if (rs !== 4096 || idlen !== 65 || record.length > rs) throw new Error("bad aes128gcm header");
    const { cek, nonce } = await deriveKeys(await ecdh(this.keys.privateKey, senderKey), this.authSecret, this.publicKey, senderKey, salt);
    const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
    const padded = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, record));
    // The last record: data, then 0x02, then optional zero padding.
    let end = padded.length - 1;
    while (end >= 0 && padded[end] === 0) end--;
    if (padded[end] !== 0x02) throw new Error("bad padding delimiter");
    return new TextDecoder().decode(padded.slice(0, end));
  }
}

export type Delivered = { browser: PushBrowser; headers: Headers; plaintext: string; status: number };

/**
 * Replaces fetch() with push services that know `browsers`: each push is
 * decrypted with the receiving browser's keys and recorded. `answer` sets what
 * an endpoint replies (a status, or "network" for a failed connection); 201 by
 * default. A call to anything else fails the test.
 */
export const fakePushService = (browsers: PushBrowser[], others?: (request: Request) => Promise<Response>) => {
  const delivered: Delivered[] = [];
  const answers = new Map<string, number | "network">();
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init);
    const browser = browsers.find((b) => b.endpoint === request.url);
    // Anything else goes to `others` (e.g. fakeGoogle's handler), if given.
    if (!browser && others) return others(request);
    if (!browser) throw new Error("Unexpected fetch");
    const answer = answers.get(browser.endpoint) ?? 201;
    if (answer === "network") throw new TypeError("Network connection lost.");
    const plaintext = await browser.decrypt(new Uint8Array(await request.arrayBuffer()));
    delivered.push({ browser, headers: request.headers, plaintext, status: answer });
    return new Response(null, { status: answer });
  });
  return {
    delivered,
    spy,
    answer: (browser: PushBrowser, status: number | "network") => answers.set(browser.endpoint, status),
    /** What was pushed to `browser`, parsed. */
    to: (browser: PushBrowser) => delivered.filter((d) => d.browser === browser).map((d) => JSON.parse(d.plaintext) as unknown),
  };
};
