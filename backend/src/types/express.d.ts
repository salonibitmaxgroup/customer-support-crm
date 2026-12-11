import type { TenantContext } from "@crm/auth";
import type { SafeUser } from "../lib/serialize-user.js";

declare global {
  namespace Express {
    interface Request {
      /** Trusted context set by the authenticate middleware. */
      auth?: TenantContext;
      /** Safe user fields set by the authenticate middleware. */
      authUser?: SafeUser;
    }
  }
}

export {};
