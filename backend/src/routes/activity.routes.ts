import { Router } from "express";
import {
  listActivitiesHandler,
  listTicketActivitiesHandler,
} from "../controllers/activity.controller.js";
import { authenticate } from "../middleware/authenticate.js";

/**
 * Mounted inside the ticket router, which already applies authenticate().
 * mergeParams exposes :ticketId from the parent route. Read-only by design:
 * activity records are never updated or deleted through the API.
 */
export function createTicketActivityRouter(): Router {
  const router = Router({ mergeParams: true });
  router.get("/", listTicketActivitiesHandler);
  return router;
}

/** Admin activity feed at /api/activities. Read-only. */
export function createActivityRouter({ jwtSecret }: { jwtSecret: string }): Router {
  const router = Router();
  router.use(authenticate(jwtSecret));
  router.get("/", listActivitiesHandler);
  return router;
}
