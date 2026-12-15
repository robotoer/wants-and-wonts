/**
 * Shared block-padding and AES-256-GCM sealing/opening primitives used by both
 * encrypted menu records (1 KiB blocks) and live-sharing box copies (4 KiB blocks).
 */

import { type Bytes, concat, copyBytes, randomBytes } from "./bytes";

export const NONCE_BYTES = 12;
export const TAG_BYTES = 16;
/** Nonce (12) + GCM authentication tag (16). */
export const AEAD_OVERHEAD_BYTES = NONCE_BYTES + TAG_BYTES;

/** 4-byte unsigned big-endian length prefix, the bytes, then zeros to the next multiple of `blockBytes`. */
export const padToBlock = (plain: Uint8Array, blockBytes: number): Bytes => {
  const padded = new Uint8Array(Math.ceil((4 + plain.length) / blockBytes) * blockBytes);
  new DataView(padded.buffer).setUint32(0, plain.length);
  padded.set(plain, 4);
  return padded;
};

/** Inverse of `padToBlock`. Returns null unless length, block multiple and zero padding all match. */
export const unpadFromBlock = (padded: Uint8Array, blockBytes: number): Bytes | null => {
  if (padded.length < 4 || padded.length % blockBytes !== 0) return null;
  const length = new DataView(padded.buffer, padded.byteOffset, padded.byteLength).getUint32(0);
  if (4 + length > padded.length || padded.length !== Math.ceil((4 + length) / blockBytes) * blockBytes) return null;
  for (let i = 4 + length; i < padded.length; i++) {
    if (padded[i] !== 0) return null;
  }
  return padded.slice(4, 4 + length);
};

/** Encrypts `plaintext` with a fresh 12-byte nonce and AES-256-GCM, returning `nonce ‖ ciphertext ‖ tag`. */
export const sealAesGcm = async (
  key: CryptoKey,
  plaintext: Uint8Array,
  additionalData: Uint8Array
): Promise<Bytes> => {
  const nonce = randomBytes(NONCE_BYTES);
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, additionalData: copyBytes(additionalData), tagLength: TAG_BYTES * 8 },
    key,
    copyBytes(plaintext)
  );
  return concat(nonce, new Uint8Array(sealed));
};

/** Opens `nonce ‖ ciphertext ‖ tag` produced by `sealAesGcm`. Throws if authentication fails. */
export const openAesGcm = async (
  key: CryptoKey,
  sealed: Uint8Array,
  additionalData: Uint8Array
): Promise<Bytes> => {
  if (sealed.length < AEAD_OVERHEAD_BYTES) throw new Error("Ciphertext too short.");
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: copyBytes(sealed.subarray(0, NONCE_BYTES)),
      additionalData: copyBytes(additionalData),
      tagLength: TAG_BYTES * 8,
    },
    key,
    copyBytes(sealed.subarray(NONCE_BYTES))
  );
  return new Uint8Array(plain);
};
