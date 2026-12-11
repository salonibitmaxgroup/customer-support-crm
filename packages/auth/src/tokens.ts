import { SignJWT, jwtVerify } from "jose";
import { AUTH_ROLES, type AuthRole } from "./context.js";

const ACCESS_TOKEN_EXPIRATION = "15m";
const REFRESH_TOKEN_EXPIRATION = "7d";
// Short-lived credential for the Socket.IO handshake only.
const SOCKET_TOKEN_EXPIRATION = "60s";
const MIN_SECRET_LENGTH = 32;

/** Socket credentials are only valid for the realtime handshake. */
export const SOCKET_TOKEN_AUDIENCE = "crm-socket";

export const TOKEN_TYPE = {
  ACCESS: "access",
  REFRESH: "refresh",
  SOCKET: "socket",
} as const;

export type TokenType = (typeof TOKEN_TYPE)[keyof typeof TOKEN_TYPE];

/** Identity claims needed to issue a token. */
export interface TokenUser {
  userId: string;
  role: AuthRole;
  tenantId?: string;
}

export interface AccessTokenPayload {
  userId: string;
  role: AuthRole;
  tokenType: "access";
  tenantId?: string;
}

export interface RefreshTokenPayload {
  userId: string;
  role: AuthRole;
  tokenType: "refresh";
  tenantId?: string;
}

export interface SocketTokenPayload {
  userId: string;
  role: AuthRole;
  tokenType: "socket";
  tenantId?: string;
}

const tokenExpiration = (tokenType: TokenType): string => {
  if (tokenType === TOKEN_TYPE.ACCESS) return ACCESS_TOKEN_EXPIRATION;
  if (tokenType === TOKEN_TYPE.REFRESH) return REFRESH_TOKEN_EXPIRATION;
  return SOCKET_TOKEN_EXPIRATION;
};

// Node provides TextEncoder at runtime; the ES2022 lib does not declare it.
const textEncoder = new (globalThis as unknown as {
  TextEncoder: new () => { encode(input: string): Uint8Array };
}).TextEncoder();

const isAuthRole = (value: unknown): value is AuthRole =>
  typeof value === "string" && (AUTH_ROLES as readonly string[]).includes(value);

const getSecretKey = (secret: string): Uint8Array => {
  if (typeof secret !== "string" || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`JWT secret must be at least ${MIN_SECRET_LENGTH} characters long`);
  }
  return textEncoder.encode(secret);
};

const assertTokenUser = ({ userId, role, tenantId }: TokenUser): void => {
  if (typeof userId !== "string" || userId.trim().length === 0) {
    throw new Error("userId must be a non-empty string");
  }
  if (!isAuthRole(role)) {
    throw new Error("role is not a supported auth role");
  }
  if (role === "SUPER_ADMIN") {
    if (tenantId !== undefined) {
      throw new Error("SUPER_ADMIN must not have a tenantId");
    }
    return;
  }
  if (typeof tenantId !== "string" || tenantId.trim().length === 0) {
    throw new Error("tenantId is required for tenant users");
  }
};

const createToken = async (
  user: TokenUser,
  secret: string,
  tokenType: TokenType,
): Promise<string> => {
  assertTokenUser(user);
  const key = getSecretKey(secret);

  const claims: Record<string, unknown> = {
    role: user.role,
    tokenType,
  };
  if (user.role !== "SUPER_ADMIN" && user.tenantId !== undefined) {
    claims.tenantId = user.tenantId;
  }

  const jwt = new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(user.userId)
    .setIssuedAt()
    .setExpirationTime(tokenExpiration(tokenType));

  // A socket credential is useless against the HTTP API.
  if (tokenType === TOKEN_TYPE.SOCKET) jwt.setAudience(SOCKET_TOKEN_AUDIENCE);

  return jwt.sign(key);
};

export async function createAccessToken(user: TokenUser, secret: string): Promise<string> {
  return createToken(user, secret, TOKEN_TYPE.ACCESS);
}

export async function createRefreshToken(user: TokenUser, secret: string): Promise<string> {
  return createToken(user, secret, TOKEN_TYPE.REFRESH);
}

/** Mint a short-lived, socket-only credential from a verified session. */
export async function createSocketToken(user: TokenUser, secret: string): Promise<string> {
  return createToken(user, secret, TOKEN_TYPE.SOCKET);
}

interface VerifiedTokenClaims {
  userId: string;
  role: AuthRole;
  tenantId?: string;
}

const verifyToken = async (
  token: string,
  secret: string,
  expectedType: TokenType,
): Promise<VerifiedTokenClaims> => {
  const key = getSecretKey(secret);
  const { payload } = await jwtVerify(token, key, {
    algorithms: ["HS256"],
    ...(expectedType === TOKEN_TYPE.SOCKET ? { audience: SOCKET_TOKEN_AUDIENCE } : {}),
  });

  if (payload.tokenType !== expectedType) {
    throw new Error(`Expected a ${expectedType} token`);
  }
  if (typeof payload.sub !== "string" || payload.sub.trim().length === 0) {
    throw new Error("Token subject is missing");
  }
  if (typeof payload.iat !== "number" || typeof payload.exp !== "number") {
    throw new Error("Token is missing issued-at or expiration claims");
  }
  if (payload.exp <= payload.iat) {
    throw new Error("Token expiration is inconsistent");
  }
  if (!isAuthRole(payload.role)) {
    throw new Error("Token role is invalid");
  }

  if (payload.role === "SUPER_ADMIN") {
    if (payload.tenantId !== undefined) {
      throw new Error("SUPER_ADMIN token must not contain a tenantId");
    }
    return { userId: payload.sub, role: payload.role };
  }

  if (typeof payload.tenantId !== "string" || payload.tenantId.trim().length === 0) {
    throw new Error("Tenant user token is missing tenantId");
  }
  return { userId: payload.sub, role: payload.role, tenantId: payload.tenantId };
};

export async function verifyAccessToken(
  token: string,
  secret: string,
): Promise<AccessTokenPayload> {
  const claims = await verifyToken(token, secret, TOKEN_TYPE.ACCESS);
  return { ...claims, tokenType: TOKEN_TYPE.ACCESS };
}

export async function verifyRefreshToken(
  token: string,
  secret: string,
): Promise<RefreshTokenPayload> {
  const claims = await verifyToken(token, secret, TOKEN_TYPE.REFRESH);
  return { ...claims, tokenType: TOKEN_TYPE.REFRESH };
}

export async function verifySocketToken(
  token: string,
  secret: string,
): Promise<SocketTokenPayload> {
  const claims = await verifyToken(token, secret, TOKEN_TYPE.SOCKET);
  return { ...claims, tokenType: TOKEN_TYPE.SOCKET };
}

