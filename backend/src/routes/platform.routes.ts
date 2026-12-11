import { Router } from "express";
import {
  createPlatformAdministratorHandler,
  createPlatformTenantHandler,
  getPlatformStatsHandler,
  getPlatformTenantHandler,
  getPlatformUserHandler,
  listPlatformAdministratorsHandler,
  listPlatformAuditLogsHandler,
  listPlatformTenantsHandler,
  listPlatformUsersHandler,
  reactivatePlatformTenantHandler,
  suspendPlatformTenantHandler,
  updatePlatformAdministratorHandler,
  updatePlatformTenantHandler,
} from "../controllers/platform.controller.js";
import { authenticate } from "../middleware/authenticate.js";

export interface PlatformRouterOptions {
  jwtSecret: string;
}

export function createPlatformRouter({ jwtSecret }: PlatformRouterOptions): Router {
  const router = Router();

  // Every platform endpoint requires a verified access token. The controller
  // then requires the database-verified SUPER_ADMIN role.
  router.use(authenticate(jwtSecret));

  router.get("/stats", getPlatformStatsHandler);

  router.get("/tenants", listPlatformTenantsHandler);
  router.post("/tenants", createPlatformTenantHandler);
  router.get("/tenants/:id", getPlatformTenantHandler);
  router.patch("/tenants/:id", updatePlatformTenantHandler);
  router.post("/tenants/:id/suspend", suspendPlatformTenantHandler);
  router.post("/tenants/:id/reactivate", reactivatePlatformTenantHandler);

  router.get("/administrators", listPlatformAdministratorsHandler);
  router.post("/administrators", createPlatformAdministratorHandler);
  router.patch("/administrators/:id", updatePlatformAdministratorHandler);

  router.get("/users", listPlatformUsersHandler);
  router.get("/users/:id", getPlatformUserHandler);

  router.get("/audit-logs", listPlatformAuditLogsHandler);

  return router;
}