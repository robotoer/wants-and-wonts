/**
 * Shared byte helpers used by both the app (including standalone handoff) and
 * the Worker server: UTF-8, base64url, hex, SHA-256, random bytes, and
 * constant-time comparisons.
 *
 * Kept dependency-free so standalone bundles (handoff/) stay tiny.
 */

/** Bytes backed by a plain ArrayBuffer, which WebCrypto accepts in both DOM and Workers. */
export type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();
const strictDecoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });

/** A 128-bit id in base64url: 22 characters. Account, menu, box, member and pairing ids all use this. */
export const ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export const isId = (value: unknown): value is string => typeof value === "string" && ID_PATTERN.test(value);

export const utf8 = (text: string): Bytes => new Uint8Array(encoder.encode(text));

/** Decodes UTF-8, throwing on invalid bytes instead of inserting U+FFFD. */
export const fromUtf8 = (bytes: Uint8Array): string => strictDecoder.decode(bytes);

/** Encodes bytes to base64url without padding, chunked so large buffers never overflow the stack. */
export const toBase64Url = (bytes: Uint8Array): string => {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  }
  return btoa(chunks.join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** Decodes base64url (no padding). Returns null for anything that isn't valid. */
export const fromBase64Url = (text: string): Bytes | null => {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
};

export const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export const fromHex = (hex: string): Bytes => {
  if (!/^(?:[0-9a-fA-F]{2})*$/.test(hex)) throw new Error("Not a hex string");
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return bytes;
};

export const concat = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

/** Copies into a fresh ArrayBuffer-backed array (WebCrypto rejects some views). */
export const copyBytes = (bytes: Uint8Array): Bytes => new Uint8Array(bytes);

export const sha256 = async (data: Uint8Array): Promise<Bytes> =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", copyBytes(data)));

export const randomBytes = (length: number): Bytes => crypto.getRandomValues(new Uint8Array(length));

/** Constant-time byte comparison. */
export const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
};

/** Compares two strings without leaking where they differ. */
export const timingSafeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};
