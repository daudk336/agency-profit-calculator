import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptHighLevelUserContext } from "./ghl-user-context.js";

function encryptCryptoJsPassphrase(value: string, passphrase: string): string {
  const salt = randomBytes(8);
  const password = Buffer.from(passphrase, "utf8");
  const blocks: Buffer[] = [];
  let previous = Buffer.alloc(0);
  let size = 0;

  while (size < 48) {
    previous = createHash("md5").update(Buffer.concat([previous, password, salt])).digest();
    blocks.push(previous);
    size += previous.length;
  }

  const material = Buffer.concat(blocks);
  const cipher = createCipheriv("aes-256-cbc", material.subarray(0, 32), material.subarray(32, 48));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([Buffer.from("Salted__"), salt, encrypted]).toString("base64");
}

describe("HighLevel user context decryption", () => {
  it("decrypts a CryptoJS-compatible agency context payload", () => {
    const secret = "test-shared-secret";
    const expected = {
      userId: "user_123",
      companyId: "company_456",
      role: "admin",
      type: "agency",
      isAgencyOwner: true,
    };
    const encrypted = encryptCryptoJsPassphrase(JSON.stringify(expected), secret);

    expect(decryptHighLevelUserContext(encrypted, secret)).toEqual(expected);
  });

  it("rejects malformed or tampered encrypted payloads", () => {
    expect(() => decryptHighLevelUserContext("not-base64", "secret")).toThrow();
    const encrypted = encryptCryptoJsPassphrase(JSON.stringify({ type: "agency" }), "secret");
    expect(() => decryptHighLevelUserContext(encrypted, "wrong-secret")).toThrow();
  });

  it("rejects oversized payloads", () => {
    expect(() => decryptHighLevelUserContext("a".repeat(32_769), "secret")).toThrow();
  });
});
