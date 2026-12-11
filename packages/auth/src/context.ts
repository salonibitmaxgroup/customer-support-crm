/**
 * Roles that belong to a tenant.
 */
export const TENANT_ROLES = ["ADMIN", "AGENT", "CUSTOMER"] as const;

export type TenantRole = (typeof TENANT_ROLES)[number];

export type SuperAdminRole = "SUPER_ADMIN";

export const AUTH_ROLES = ["SUPER_ADMIN", ...TENANT_ROLES] as const;

export type AuthRole = (typeof AUTH_ROLES)[number];

/** Context for a user who belongs to exactly one tenant. */
export interface TenantUserContext {
  userId: string;
  tenantId: string;
  role: TenantRole;
}

/** Context for a platform administrator. tenantId is forbidden. */
export interface SuperAdminContext {
  userId: string;
  role: SuperAdminRole;
  tenantId?: never;
}

/**
 * Authenticated server-side context.
 * A tenant user always has tenantId; a Super Admin never does.
 */
export type TenantContext = TenantUserContext | SuperAdminContext;
