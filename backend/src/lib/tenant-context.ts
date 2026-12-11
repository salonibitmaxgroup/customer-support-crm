import type { Request } from "express";
import type { TenantUserContext } from "@crm/auth";
import { HttpError } from "./http-error.js";

/**
 * Return the authenticated tenant context.
 * Ticket endpoints are tenant endpoints, so a platform Super Admin is denied
 * instead of being given implicit access to a tenant.
 */
export function requireTenantContext(req: Request): TenantUserContext {
  const auth = req.auth;
  if (!auth) {
    throw new HttpError(401, "UNAUTHORIZED", "Authentication required");
  }
  if (auth.role === "SUPER_ADMIN") {
    throw new HttpError(403, "FORBIDDEN", "Tenant access required");
  }
  return auth;
}
