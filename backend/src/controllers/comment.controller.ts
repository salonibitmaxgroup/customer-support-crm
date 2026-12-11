import type { RequestHandler } from "express";
import { requireTenantContext } from "../lib/tenant-context.js";
import {
  commentListQuerySchema,
  commentTicketParamsSchema,
  createCommentSchema,
} from "../lib/comment-validation.js";
import { parseBody } from "../lib/validation.js";
import { createComment, listComments } from "../services/comment.service.js";

/** GET /api/tickets/:ticketId/comments */
export const listCommentsHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { ticketId } = parseBody(commentTicketParamsSchema, req.params, "Route parameters");
  const query = parseBody(commentListQuerySchema, req.query, "Query parameters");
  res.status(200).json(await listComments(actor, ticketId, query));
};

/** POST /api/tickets/:ticketId/comments */
export const createCommentHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { ticketId } = parseBody(commentTicketParamsSchema, req.params, "Route parameters");
  const input = parseBody(createCommentSchema, req.body);
  res.status(201).json(await createComment(actor, ticketId, input));
};
