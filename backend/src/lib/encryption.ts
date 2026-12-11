import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * AES-256-GCM encryption for stored credentials (SMTP password, OAuth refresh
 * tokens). The key comes from EMAIL_ENCRYPTION_KEY and never leaves the server.
 */

const ALGORITHM = "aes-256-gcm";
const VERSION = "v1";
const IV_LENGTH = 12;

const deriveKey = (secret: string): Buffer =>
  createHash("sha256").update(secret, "utf8").digest();

export function encryptSecret(plaintext: string, secret: string): string {
  if (typeof plaintext !== "string" || plaintext.length === 0) {
    throw new Error("Cannot encrypt an empty value");
  }
  if (typeof secret !== "string" || secret.length === 0) {
    throw new Error("Encryption key is missing");
  }
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, deriveKey(secret), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64"), tag.toString("base64"), encrypted.toString("base64")].join(".");
}

export function decryptSecret(value: string, secret: string): string {
  const [version, iv, tag, data] = value.split(".");
  if (version !== VERSION || !iv || !tag || !data) {
    throw new Error("Stored secret is invalid");
  }
  const decipher = createDecipheriv(ALGORITHM, deriveKey(secret), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

/** Mask a value for display: ab***@example.com or ***. */
export function maskValue(value: string | undefined): string | undefined {
  if (value === undefined || value.length === 0) return undefined;
  const atIndex = value.indexOf("@");
  if (atIndex > 0) {
    const name = value.slice(0, atIndex);
    const domain = value.slice(atIndex);
    const visible = name.slice(0, Math.min(2, name.length));
    return visible + "***" + domain;
  }
  return "***";
}
