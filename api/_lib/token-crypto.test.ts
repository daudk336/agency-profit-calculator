import { afterEach, describe, expect, it } from "vitest";
import { decryptToken, encryptToken } from "./token-crypto.js";

const originalKey = process.env.GHL_TOKEN_ENCRYPTION_KEY;

afterEach(() => {
  if (originalKey === undefined) delete process.env.GHL_TOKEN_ENCRYPTION_KEY;
  else process.env.GHL_TOKEN_ENCRYPTION_KEY = originalKey;
});

describe("GHL OAuth token encryption", () => {
  it("round-trips tokens using AES-256-GCM", () => {
    process.env.GHL_TOKEN_ENCRYPTION_KEY = "a".repeat(64);
    const encrypted = encryptToken("ghl-access-token-secret");
    expect(encrypted).not.toContain("ghl-access-token-secret");
    expect(decryptToken(encrypted)).toBe("ghl-access-token-secret");
  });

  it("rejects missing or malformed encryption keys", () => {
    delete process.env.GHL_TOKEN_ENCRYPTION_KEY;
    expect(() => encryptToken("token")).toThrow(/32-byte hex key/);
  });

  it("rejects tampered ciphertext", () => {
    process.env.GHL_TOKEN_ENCRYPTION_KEY = "b".repeat(64);
    const encrypted = encryptToken("token");
    const parts = encrypted.split(".");
    parts[3] = `${parts[3][0] === "A" ? "B" : "A"}${parts[3].slice(1)}`;
    expect(() => decryptToken(parts.join("."))).toThrow();
  });
});
