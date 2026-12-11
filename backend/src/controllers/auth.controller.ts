import type { RequestHandler } from "express";
import {
  createAccessToken,
  createRefreshToken,
  createSocketToken,
  verifyPassword,
  verifyRefreshToken,
  type RefreshTokenPayload,
  type TokenUser,
} from "@crm/auth";
import {
  TENANT_STATUS,
  TenantModel,
  USER_STATUS,
  UserModel,
} from "@crm/database";
import { HttpError } from "../lib/http-error.js";
import { toSafeUser } from "../lib/serialize-user.js";
import { loginSchema, parseBody, refreshSchema } from "../lib/validation.js";
import {
  buildLoginUserFilter,
  resolveAuthContext,
  toTokenUser,
} from "../services/auth.service.js";

// One generic message for every credential failure. It never reveals whether
// an email, a company or an account exists, or why access was denied.
const invalidCredentials = (): HttpError =>
  new HttpError(401, "INVALID_CREDENTIALS", "Invalid email, password or company");

const unauthorized = (message = "Authentication required"): HttpError =>
  new HttpError(401, "UNAUTHORIZED", message);

const issueTokens = async (user: TokenUser, jwtSecret: string) => ({
  accessToken: await createAccessToken(user, jwtSecret),
  refreshToken: await createRefreshToken(user, jwtSecret),
});

/** bcrypt cannot process every input (for example more than 72 bytes). */
const isPasswordValid = async (password: string, passwordHash: string): Promise<boolean> => {
  try {
    return await verifyPassword(password, passwordHash);
  } catch {
    return false;
  }
};

/** Resolve a tenant by slug. Missing or suspended tenants look the same. */
const resolveActiveTenantId = async (slug: string) => {
  const tenant = await TenantModel.findOne({ slug });
  if (!tenant || tenant.status !== TENANT_STATUS.ACTIVE) {
    throw invalidCredentials();
  }
  return tenant._id;
};

const verifyRefreshOrFail = async (
  refreshToken: string,
  jwtSecret: string,
): Promise<RefreshTokenPayload> => {
  try {
    return await verifyRefreshToken(refreshToken, jwtSecret);
  } catch {
    throw unauthorized("Invalid or expired refresh token");
  }
};

/** POST /api/auth/login */
export function createLoginHandler(jwtSecret: string): RequestHandler {
  return async (req, res) => {
    const { email, password, tenantSlug } = parseBody(loginSchema, req.body);

    // Tenant is resolved from the slug, never from a client-supplied id.
    const tenantId =
      tenantSlug === undefined ? undefined : await resolveActiveTenantId(tenantSlug);

    const user = await UserModel.findOne(buildLoginUserFilter(email, tenantId)).select(
      "+passwordHash",
    );
    if (!user || user.status !== USER_STATUS.ACTIVE) {
      throw invalidCredentials();
    }
    if (!(await isPasswordValid(password, user.passwordHash))) {
      throw invalidCredentials();
    }

    const tokenUser = toTokenUser({
      id: user._id.toString(),
      role: user.role,
      tenantId: user.tenantId,
    });
    const tokens = await issueTokens(tokenUser, jwtSecret);

    res.status(200).json({ ...tokens, user: toSafeUser(user) });
  };
}

/** POST /api/auth/refresh */
export function createRefreshHandler(jwtSecret: string): RequestHandler {
  return async (req, res) => {
    const { refreshToken } = parseBody(refreshSchema, req.body);
    const claims = await verifyRefreshOrFail(refreshToken, jwtSecret);

    // Re-check the current database state. A token is never enough on its own.
    const user = await UserModel.findById(claims.userId);
    if (!user) throw unauthorized("Invalid or expired refresh token");

    const context = resolveAuthContext(
      {
        id: user._id.toString(),
        role: user.role,
        status: user.status,
        tenantId: user.tenantId,
      },
      claims,
    );
    if (!context) throw unauthorized("Invalid or expired refresh token");

    if (context.role !== "SUPER_ADMIN") {
      const tenant = await TenantModel.findById(context.tenantId);
      if (!tenant || tenant.status !== TENANT_STATUS.ACTIVE) {
        throw unauthorized("Invalid or expired refresh token");
      }
    }

    const tokenUser: TokenUser =
      context.role === "SUPER_ADMIN"
        ? { userId: context.userId, role: "SUPER_ADMIN" }
        : { userId: context.userId, role: context.role, tenantId: context.tenantId };

    res.status(200).json(await issueTokens(tokenUser, jwtSecret));
  };
}

/**
 * POST /api/auth/socket-token (requires authenticate middleware)
 * Mints a 60 second, socket-only credential. The browser never receives the
 * access or refresh token that authenticates this request.
 */
export function createSocketTokenHandler(jwtSecret: string): RequestHandler {
  return async (req, res) => {
    if (!req.auth) throw unauthorized();
    const token = await createSocketToken(
      req.auth.role === "SUPER_ADMIN"
        ? { userId: req.auth.userId, role: "SUPER_ADMIN" }
        : { userId: req.auth.userId, role: req.auth.role, tenantId: req.auth.tenantId },
      jwtSecret,
    );
    res.status(200).json({ token, expiresIn: 60 });
  };
}

/** GET /api/auth/me (requires authenticate middleware) */
export function createMeHandler(): RequestHandler {
  return (req, res) => {
    if (!req.auth || !req.authUser) {
      throw unauthorized();
    }
    res.status(200).json({ user: req.authUser });
  };
}

