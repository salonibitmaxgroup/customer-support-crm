import type { AuthRole, TenantContext, TokenUser } from "@crm/auth";
import {
  USER_ROLE,
  USER_STATUS,
  type User,
  type UserRole,
  type UserStatus,
} from "@crm/database";

/**
 * Build the user lookup for a login attempt.
 * - With a resolved tenantId, the lookup is always scoped to that tenant.
 * - Without it, only a platform Super Admin (no tenantId) can match, so a
 *   tenant user can never log in without a tenantSlug.
 */
export function buildLoginUserFilter(
  email: string,
  tenantId?: NonNullable<User["tenantId"]>,
) {
  if (tenantId) {
    return { email, tenantId };
  }
  return { email, role: USER_ROLE.SUPER_ADMIN, tenantId: { $exists: false } };
}

/** Minimal user data needed to rebuild an auth context from a token. */
export interface AuthUserSnapshot {
  id: string;
  role: UserRole;
  status: UserStatus;
  tenantId?: { toString(): string } | null;
}

/** Claims already verified by @crm/auth. */
export interface AuthTokenClaims {
  userId: string;
  role: AuthRole;
  tenantId?: string;
}

/**
 * Rebuild the trusted auth context from the database user and the verified
 * token claims. Request bodies are never an input.
 */
export function resolveAuthContext(
  user: AuthUserSnapshot,
  claims: AuthTokenClaims,
): TenantContext | null {
  if (user.id !== claims.userId) return null;
  if (user.status !== USER_STATUS.ACTIVE) return null;
  if (user.role !== claims.role) return null;

  if (claims.role === "SUPER_ADMIN") {
    // A Super Admin never carries a tenant, in the database or in the token.
    if (user.tenantId != null || claims.tenantId !== undefined) return null;
    return { userId: user.id, role: "SUPER_ADMIN" };
  }

  if (user.tenantId == null) return null;
  if (claims.tenantId === undefined) return null;
  if (user.tenantId.toString() !== claims.tenantId) return null;

  return { userId: user.id, tenantId: claims.tenantId, role: claims.role };
}

/** Build token claims from a database user. */
export function toTokenUser(user: {
  id: string;
  role: UserRole;
  tenantId?: { toString(): string } | null;
}): TokenUser {
  if (user.role === USER_ROLE.SUPER_ADMIN) {
    return { userId: user.id, role: "SUPER_ADMIN" };
  }
  if (user.tenantId == null) {
    throw new Error("Tenant user is missing a tenantId");
  }
  return { userId: user.id, role: user.role, tenantId: user.tenantId.toString() };
}
