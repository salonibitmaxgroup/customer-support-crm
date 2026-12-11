import { Router } from "express";
import {
  assignTicketHandler,
  createTicketHandler,
  getTicketHandler,
  listTicketsHandler,
  updateTicketHandler,
} from "../controllers/ticket.controller.js";
import { authenticate } from "../middleware/authenticate.js";
import { createTicketActivityRouter } from "./activity.routes.js";
import { createCommentRouter } from "./comment.routes.js";

export interface TicketRouterOptions {
  jwtSecret: string;
}

export function createTicketRouter({ jwtSecret }: TicketRouterOptions): Router {
  const router = Router();

  // Every ticket endpoint requires a verified access token.
  router.use(authenticate(jwtSecret));

  router.post("/", createTicketHandler);
  router.get("/", listTicketsHandler);
  router.get("/:id", getTicketHandler);
  router.patch("/:id", updateTicketHandler);
  router.patch("/:id/assign", assignTicketHandler);

  // Nested conversation endpoints share the same authentication and access rules.
  router.use("/:ticketId/comments", createCommentRouter());
  router.use("/:ticketId/activities", createTicketActivityRouter());

  return router;
}


