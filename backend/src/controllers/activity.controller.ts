import type { RequestHandler } from "express";
import { requireTenantContext } from "../lib/tenant-context.js";
import {
  activityListQuerySchema,
  activityTicketParamsSchema,
  ticketActivityListQuerySchema,
} from "../lib/activity-validation.js";
import { parseBody } from "../lib/validation.js";
import { listActivities, listTicketActivities } from "../services/activity.service.js";

/** GET /api/tickets/:ticketId/activities */
export const listTicketActivitiesHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { ticketId } = parseBody(activityTicketParamsSchema, req.params, "Route parameters");
  const query = parseBody(ticketActivityListQuerySchema, req.query, "Query parameters");
  res.status(200).json(await listTicketActivities(actor, ticketId, query));
};

/** GET /api/activities (admin only) */
export const listActivitiesHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const query = parseBody(activityListQuerySchema, req.query, "Query parameters");
  res.status(200).json(await listActivities(actor, query));
};
