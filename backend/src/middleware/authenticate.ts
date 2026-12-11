import type { RequestHandler } from "express";
import { verifyAccessToken, type AccessTokenPayload } from "@crm/auth";
import { TENANT_STATUS, TenantModel, UserModel } from "@crm/database";
import { HttpError } from "../lib/http-error.js";
import { toSafeUser } from "../lib/serialize-user.js";
import { resolveAuthContext } from "../services/auth.service.js";

const unauthorized = (): HttpError =>
  new HttpError(401, "UNAUTHORIZED", "Authentication required");

/** Read a Bearer token. The scheme is case-insensitive per RFC 6750. */
const readBearerToken = (header: string | undefined): string | null => {
  if (!header) return null;
  const [scheme, ...rest] = header.split(" ");
  if (!scheme || scheme.toLowerCase() !== "bearer") return null;
  const token = rest.join(" ").trim();
  return token.length > 0 ? token : null;
};

/**
 * Access-token guard.
 * Verifies the token, reloads the user and tenant from MongoDB, and only then
 * builds the request context. Request input never supplies a tenantId.
 */
export function authenticate(jwtSecret: string): RequestHandler {
  return async (req, _res, next) => {
    try {
      const token = readBearerToken(req.headers.authorization);
      if (!token) throw unauthorized();

      let claims: AccessTokenPayload;
      try {
        claims = await verifyAccessToken(token, jwtSecret);
      } catch {
        // Also rejects refresh tokens, expired tokens and bad signatures.
        throw unauthorized();
      }

      const user = await UserModel.findById(claims.userId);
      if (!user) throw unauthorized();

      const context = resolveAuthContext(
        {
          id: user._id.toString(),
          role: user.role,
          status: user.status,
          tenantId: user.tenantId,
        },
        claims,
      );
      if (!context) throw unauthorized();

      // Tenant users need a live, active tenant. Super Admin has no tenant.
      if (context.role !== "SUPER_ADMIN") {
        const tenant = await TenantModel.findById(context.tenantId);
        if (!tenant || tenant.status !== TENANT_STATUS.ACTIVE) throw unauthorized();
      }

      req.auth = context;
      req.authUser = toSafeUser(user);
      next();
    } catch (error) {
      next(error);
    }
  };
}
