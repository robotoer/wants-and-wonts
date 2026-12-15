import { describe, expect, it } from "vitest";
import {
  fromBase64Url,
  fromHex,
  fromUtf8,
  isId,
  randomBytes,
  sameBytes,
  timingSafeEqual,
  toBase64Url,
  toHex,
  utf8,
} from "./bytes";
import {
  BOX_PROTOCOL,
  SYNC_PROTOCOL,
  canonicalBoxRequest,
  canonicalSyncRequest,
  idFromPublicKey,
  parseAuthHeader,
  requestPath,
  rotationMessage,
} from "./protocol";
import { openAesGcm, padToBlock, sealAesGcm, unpadFromBlock } from "./block-crypto";

describe("shared/bytes", () => {
  it("round-trips base64url including large multi-chunk buffers (> 32 KiB)", () => {
    const big = new Uint8Array(100_000);
    for (let i = 0; i < big.length; i++) big[i] = i & 0xff;
    const encoded = toBase64Url(big);
    expect(encoded).not.toMatch(/[+/=]/);
    const decoded = fromBase64Url(encoded);
    expect(decoded).not.toBeNull();
    expect(sameBytes(decoded!, big)).toBe(true);
  });

  it("compares bytes and strings in constant time and validates 22-char ids", () => {
    const a = utf8("hello");
    const b = utf8("hello");
    const c = utf8("hellx");
    expect(sameBytes(a, b)).toBe(true);
    expect(sameBytes(a, c)).toBe(false);
    expect(sameBytes(a, utf8("hi"))).toBe(false);
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "ab")).toBe(false);
    expect(isId(toBase64Url(randomBytes(16)))).toBe(true);
    expect(isId("short")).toBe(false);
    expect(fromUtf8(fromHex(toHex(utf8("café"))))).toBe("café");
  });
});

describe("shared/protocol", () => {
  it("builds canonical request lines and rotation messages", () => {
    expect(canonicalSyncRequest("get", "/v1/menus?since=0", 123, "hash")).toBe(
      `${SYNC_PROTOCOL}\nGET\n/v1/menus?since=0\n123\nhash`
    );
    expect(canonicalBoxRequest("put", "/v1/boxes/a/copies/b", 456, "hash")).toBe(
      `${BOX_PROTOCOL}\nPUT\n/v1/boxes/a/copies/b\n456\nhash`
    );
    expect(rotationMessage("oldId", "newId", 789)).toBe(`${SYNC_PROTOCOL}\nrotate\noldId\nnewId\n789`);
  });

  it("normalizes request paths and rejects cross-origin or fragments", () => {
    expect(requestPath("/v1/menus?since=0")).toBe("/v1/menus?since=0");
    expect(() => requestPath("https://evil.test/v1")).toThrow();
    expect(() => requestPath("//evil.test/v1")).toThrow();
    expect(() => requestPath("/v1/menus#frag")).toThrow();
  });

  it("parses MenuSync and MenuBox auth headers safely", async () => {
    const parsed = parseAuthHeader("MenuSync v1 account=abc, key=def, ts=100, sig=ghi", "MenuSync");
    expect(parsed).toEqual({ account: "abc", key: "def", ts: "100", sig: "ghi" });
    expect(Object.getPrototypeOf(parsed)).toBeNull();
    expect(parseAuthHeader("MenuBox v1 box=abc", "MenuSync")).toBeNull();
    expect(parseAuthHeader("MenuSync v1 malformed", "MenuSync")).toBeNull();
    const id = await idFromPublicKey(new Uint8Array(32));
    expect(isId(id)).toBe(true);
  });
});

describe("shared/block-crypto", () => {
  it("pads and unpads to block multiples and rejects tampered padding", () => {
    const plain = utf8("secret payload");
    const padded = padToBlock(plain, 1024);
    expect(padded.length).toBe(1024);
    expect(sameBytes(unpadFromBlock(padded, 1024)!, plain)).toBe(true);

    const tampered = new Uint8Array(padded);
    tampered[tampered.length - 1] = 1;
    expect(unpadFromBlock(tampered, 1024)).toBeNull();
    expect(unpadFromBlock(padded.slice(0, 100), 1024)).toBeNull();
  });

  it("seals and opens AES-256-GCM with additional data", async () => {
    const key = (await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])) as CryptoKey;
    const aad = utf8("aad");
    const plain = utf8("hello world");
    const sealed = await sealAesGcm(key, plain, aad);
    const opened = await openAesGcm(key, sealed, aad);
    expect(fromUtf8(opened)).toBe("hello world");
    await expect(openAesGcm(key, sealed, utf8("wrong"))).rejects.toThrow();
  });
});
