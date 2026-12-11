/** Roles the backend can return for a signed-in user. */
export type UserRole = "SUPER_ADMIN" | "ADMIN" | "AGENT" | "CUSTOMER";

/** The safe user shape returned by GET /api/auth/me. */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  tenantId?: string;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: "Super admin",
  ADMIN: "Admin",
  AGENT: "Agent",
  CUSTOMER: "Customer",
};

/** Roles that belong to a tenant workspace. */
export function isTenantRole(role: UserRole): boolean {
  return role !== "SUPER_ADMIN";
}
