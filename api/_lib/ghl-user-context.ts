import { createDecipheriv, createHash } from "node:crypto";

/**
 * HighLevel documents its Shared Secret user-context payload as CryptoJS
 * AES passphrase ciphertext (OpenSSL salted format).
 */
export function decryptHighLevelUserContext(encryptedData: string, passphrase: string): Record<string, unknown> {
  if (!encryptedData || encryptedData.length > 32_768 || !passphrase) {
    throw new Error("Invalid HighLevel user context");
  }

  const packed = Buffer.from(encryptedData, "base64");
  if (packed.length < 32 || packed.subarray(0, 8).toString("ascii") !== "Salted__") {
    throw new Error("Invalid HighLevel encrypted payload");
  }

  const salt = packed.subarray(8, 16);
  const ciphertext = packed.subarray(16);
  if (ciphertext.length === 0 || ciphertext.length % 16 !== 0) {
    throw new Error("Invalid HighLevel encrypted payload");
  }

  const password = Buffer.from(passphrase, "utf8");
  const material: Buffer[] = [];
  let previous = Buffer.alloc(0);
  let length = 0;

  while (length < 48) {
    previous = createHash("md5").update(Buffer.concat([previous, password, salt])).digest();
    material.push(previous);
    length += previous.length;
  }

  const keyAndIv = Buffer.concat(material);
  const decipher = createDecipheriv("aes-256-cbc", keyAndIv.subarray(0, 32), keyAndIv.subarray(32, 48));
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  const parsed: unknown = JSON.parse(plaintext);

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid HighLevel user context shape");
  }

  return parsed as Record<string, unknown>;
}
