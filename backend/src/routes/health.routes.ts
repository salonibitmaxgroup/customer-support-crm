import { Router } from "express";
import { pingDatabase } from "@crm/database";

export interface HealthRouterOptions {
  /** Injected for tests; production uses the real MongoDB ping. */
  checkDatabase?: () => Promise<boolean>;
  /** Optional queue probe. Only checked when the deployment runs BullMQ. */
  checkEmailQueue?: () => Promise<boolean>;
}

/**
 * Health routes are mounted at /api:
 *   GET /api/health - liveness only. The process can answer requests.
 *   GET /api/ready  - readiness. Required dependencies must be usable.
 *
 * Neither response includes connection strings, credentials or stack traces.
 */
export function createHealthRouter({
  checkDatabase = pingDatabase,
  checkEmailQueue,
}: HealthRouterOptions = {}): Router {
  const router = Router();

  router.get("/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  router.get("/ready", async (_req, res) => {
    const [databaseReady, emailQueueReady] = await Promise.all([
      checkDatabase().catch(() => false),
      checkEmailQueue === undefined ? Promise.resolve(true) : checkEmailQueue().catch(() => false),
    ]);

    const checks = {
      database: databaseReady ? "up" : "down",
      ...(checkEmailQueue === undefined ? {} : { emailQueue: emailQueueReady ? "up" : "down" }),
    };

    if (!databaseReady || !emailQueueReady) {
      res.status(503).json({ status: "not_ready", checks });
      return;
    }

    res.status(200).json({ status: "ready", checks });
  });

  return router;
}