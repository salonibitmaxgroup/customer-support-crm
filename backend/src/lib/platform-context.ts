import type { Request } from "express";
import type { SuperAdminContext } from "@crm/auth";
import { HttpError } from "./http-error.js";

/**
 * Return the authenticated platform context.
 * The role comes from the database-backed authenticate middleware, never from
 * request input. Tenant endpoints use requireTenantContext instead.
 */
export function requireSuperAdmin(req: Request): SuperAdminContext {
  const auth = req.auth;
  if (!auth) {
    throw new HttpError(401, "UNAUTHORIZED", "Authentication required");
  }
  if (auth.role !== "SUPER_ADMIN") {
    throw new HttpError(403, "FORBIDDEN", "Super Admin access required");
  }
  return auth;
}