import type { RequestHandler } from "express";
import { requireTenantContext } from "../lib/tenant-context.js";
import {
  assignTicketSchema,
  createTicketSchema,
  ticketIdParamsSchema,
  ticketListQuerySchema,
  updateTicketSchema,
} from "../lib/ticket-validation.js";
import { parseBody } from "../lib/validation.js";
import {
  assignTicket,
  createTicket,
  getTicket,
  listTickets,
  updateTicket,
} from "../services/ticket.service.js";

/** POST /api/tickets */
export const createTicketHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const input = parseBody(createTicketSchema, req.body);
  const ticket = await createTicket(actor, input);
  res.status(201).json(ticket);
};

/** GET /api/tickets */
export const listTicketsHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const query = parseBody(ticketListQuerySchema, req.query, "Query parameters");
  res.status(200).json(await listTickets(actor, query));
};

/** GET /api/tickets/:id */
export const getTicketHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(ticketIdParamsSchema, req.params, "Route parameters");
  res.status(200).json(await getTicket(actor, id));
};

/** PATCH /api/tickets/:id */
export const updateTicketHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(ticketIdParamsSchema, req.params, "Route parameters");
  const input = parseBody(updateTicketSchema, req.body);
  res.status(200).json(await updateTicket(actor, id, input));
};

/** PATCH /api/tickets/:id/assign */
export const assignTicketHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(ticketIdParamsSchema, req.params, "Route parameters");
  const input = parseBody(assignTicketSchema, req.body);
  res.status(200).json(await assignTicket(actor, id, input));
};
