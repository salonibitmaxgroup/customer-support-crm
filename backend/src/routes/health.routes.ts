import { Router } from "express";
import { pingDatabase } from "@crm/database";

export interface HealthRouterOptions {
  /** Injected for tests; production uses the real MongoDB ping. */
  checkDatabase?: () => Promise<boolean>;
}

/**
 * Health routes are mounted at /api:
 *   GET /api/health - liveness only. The process can answer requests.
 *   GET /api/ready  - readiness. Required dependencies must be usable.
 *
 * Neither response includes connection strings, credentials or stack traces.
 */
export function createHealthRouter({ checkDatabase = pingDatabase }: HealthRouterOptions = {}): Router {
  const router = Router();

  router.get("/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  router.get("/ready", async (_req, res) => {
    const databaseReady = await checkDatabase().catch(() => false);
    if (!databaseReady) {
      res.status(503).json({
        status: "not_ready",
        checks: { database: "down" },
      });
      return;
    }

    res.status(200).json({
      status: "ready",
      checks: { database: "up" },
    });
  });

  return router;
}
