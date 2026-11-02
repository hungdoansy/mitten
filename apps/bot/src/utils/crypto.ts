import crypto from "node:crypto"

import { config } from "@/config"

/** GCM's full tag. Pinned on both sides: without it, decryption accepts a tag as short as 4 bytes. */
const AUTH_TAG_LENGTH = 16

/**
 * The AES key: SHA-256 of `ENCRYPTION_KEY`. A plain hash is enough because the env schema requires
 * a long random key, so there is nothing to stretch, and every stored token stays readable.
 */
const cipherKey = () => crypto.createHash("sha256").update(config.app.encryptionKey).digest()

export function encryptToken(token: string): string {
  const iv = crypto.randomBytes(16)
  const cipher = crypto.createCipheriv("aes-256-gcm", cipherKey(), iv, { authTagLength: AUTH_TAG_LENGTH })
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()])
  const authTag = cipher.getAuthTag()

  // return base64 encoded (iv + authTag + ciphertext)
  return Buffer.concat([iv, authTag, encrypted]).toString("base64")
}

/**
 * Constant-time string comparison for secrets (auth tokens). Guards against
 * timing attacks that a plain `===` would leak. Returns false on any length
 * mismatch without branching on content.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const bufB = Buffer.from(b, "utf8")
  // Reject an oversized candidate before allocating a buffer for it — guards
  // against memory exhaustion from an attacker-supplied header. A string's
  // UTF-16 length never exceeds its UTF-8 byte length, and a valid match has
  // equal byte length, so this never rejects a legitimate token.
  if (a.length > bufB.length) return false
  const bufA = Buffer.from(a, "utf8")
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

export function decryptToken(encryptedToken: string): string {
  const raw = Buffer.from(encryptedToken, "base64")
  if (raw.length < 16 + AUTH_TAG_LENGTH) throw new Error("Encrypted token is too short")
  const iv = raw.subarray(0, 16)
  const authTag = raw.subarray(16, 16 + AUTH_TAG_LENGTH)
  const ciphertext = raw.subarray(16 + AUTH_TAG_LENGTH)

  const decipher = crypto.createDecipheriv("aes-256-gcm", cipherKey(), iv, { authTagLength: AUTH_TAG_LENGTH })
  decipher.setAuthTag(authTag)

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  return decrypted.toString("utf8")
}
