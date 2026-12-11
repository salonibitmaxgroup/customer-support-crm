import type { RequestHandler } from "express";
import { requireTenantContext } from "../lib/tenant-context.js";
import {
  agentIdParamsSchema,
  agentListQuerySchema,
  createAgentSchema,
  updateAgentSchema,
} from "../lib/agent-validation.js";
import { parseBody } from "../lib/validation.js";
import {
  createAgent,
  deactivateAgent,
  getAgent,
  listAgents,
  updateAgent,
} from "../services/agent.service.js";

/** POST /api/agents */
export const createAgentHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const input = parseBody(createAgentSchema, req.body);
  res.status(201).json(await createAgent(actor, input));
};

/** GET /api/agents */
export const listAgentsHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const query = parseBody(agentListQuerySchema, req.query, "Query parameters");
  res.status(200).json(await listAgents(actor, query));
};

/** GET /api/agents/:id */
export const getAgentHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(agentIdParamsSchema, req.params, "Route parameters");
  res.status(200).json(await getAgent(actor, id));
};

/** PATCH /api/agents/:id */
export const updateAgentHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(agentIdParamsSchema, req.params, "Route parameters");
  const input = parseBody(updateAgentSchema, req.body);
  res.status(200).json(await updateAgent(actor, id, input));
};

/** DELETE /api/agents/:id (soft deactivation) */
export const deleteAgentHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(agentIdParamsSchema, req.params, "Route parameters");
  res.status(200).json(await deactivateAgent(actor, id));
};
