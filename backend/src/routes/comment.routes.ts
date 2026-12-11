import { Router } from "express";
import {
  createCommentHandler,
  listCommentsHandler,
} from "../controllers/comment.controller.js";

/**
 * Mounted inside the ticket router, which already applies authenticate().
 * mergeParams exposes :ticketId from the parent route.
 */
export function createCommentRouter(): Router {
  const router = Router({ mergeParams: true });

  router.get("/", listCommentsHandler);
  router.post("/", createCommentHandler);

  return router;
}
