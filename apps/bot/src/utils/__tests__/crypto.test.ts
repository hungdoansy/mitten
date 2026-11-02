import crypto from "node:crypto"

import { constantTimeEqual, decryptToken, encryptToken } from "@/utils/crypto"

describe("crypto token encryption", () => {
  it("round-trips a token back to its original value", () => {
    const token = "ghs_secretInstallationToken123"
    expect(decryptToken(encryptToken(token))).toBe(token)
  })

  it("handles empty and unicode payloads", () => {
    expect(decryptToken(encryptToken(""))).toBe("")
    const unicode = "🔐 mật khẩu — café"
    expect(decryptToken(encryptToken(unicode))).toBe(unicode)
  })

  it("produces a different ciphertext each call (random IV)", () => {
    const token = "same-input"
    expect(encryptToken(token)).not.toBe(encryptToken(token))
  })

  it("still reads a token encrypted before the tag length was pinned", () => {
    // Written by the previous encryptToken (no authTagLength option) with jest.setup's key.
    const key = crypto.createHash("sha256").update("test-encryption-key-32-bytes-long!!").digest()
    const iv = crypto.randomBytes(16)
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv)
    const body = Buffer.concat([cipher.update("gho_old", "utf8"), cipher.final()])
    const legacy = Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64")
    expect(decryptToken(legacy)).toBe("gho_old")
  })

  it("rejects a truncated token rather than checking a short tag", () => {
    const raw = Buffer.from(encryptToken("sensitive"), "base64")
    expect(() => decryptToken(raw.subarray(0, 20).toString("base64"))).toThrow()
  })

  it("rejects a tampered ciphertext (GCM auth tag mismatch)", () => {
    const encrypted = encryptToken("sensitive")
    const raw = Buffer.from(encrypted, "base64")
    raw[raw.length - 1] ^= 0xff // flip a bit in the ciphertext
    const tampered = raw.toString("base64")
    expect(() => decryptToken(tampered)).toThrow()
  })
})

describe("constantTimeEqual", () => {
  it("returns true for identical strings", () => {
    expect(constantTimeEqual("same-value", "same-value")).toBe(true)
  })

  it("returns false for differing same-length strings", () => {
    expect(constantTimeEqual("abcdef", "abcxef")).toBe(false)
  })

  it("returns false on length mismatch without throwing", () => {
    expect(constantTimeEqual("short", "longer-value")).toBe(false)
    expect(constantTimeEqual("", "nonempty")).toBe(false)
  })

  it("treats two empty strings as equal", () => {
    expect(constantTimeEqual("", "")).toBe(true)
  })

  it("rejects an oversized candidate without throwing (DoS guard)", () => {
    expect(constantTimeEqual("x".repeat(100_000), "short-secret")).toBe(false)
  })

  it("compares by byte length, so multibyte differences are unequal", () => {
    expect(constantTimeEqual("café", "cafe")).toBe(false)
  })
})
