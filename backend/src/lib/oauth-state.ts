import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** Signed OAuth state: proves which tenant started the Google flow. */
export interface OAuthStatePayload {
  tenantId: string;
  userId: string;
  exp: number;
  nonce: string;
}

const STATE_TTL_SECONDS = 600;

export function createOAuthState(
  input: { tenantId: string; userId: string },
  secret: string,
  now: number = Date.now(),
): string {
  const payload: OAuthStatePayload = {
    tenantId: input.tenantId,
    userId: input.userId,
    exp: Math.floor(now / 1000) + STATE_TTL_SECONDS,
    nonce: randomBytes(12).toString("hex"),
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", secret).update(body).digest("base64url");
  return body + "." + signature;
}

/** Returns null for a tampered, malformed or expired state. */
export function verifyOAuthState(
  state: string,
  secret: string,
  now: number = Date.now(),
): OAuthStatePayload | null {
  if (typeof state !== "string") return null;
  const [body, signature] = state.split(".");
  if (!body || !signature) return null;

  const expected = Buffer.from(
    createHmac("sha256", secret).update(body).digest("base64url"),
  );
  const provided = Buffer.from(signature);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as OAuthStatePayload;
    if (
      typeof payload.tenantId !== "string" ||
      typeof payload.userId !== "string" ||
      typeof payload.exp !== "number" ||
      typeof payload.nonce !== "string"
    ) {
      return null;
    }
    if (payload.exp * 1000 < now) return null;
    return payload;
  } catch {
    return null;
  }
}
