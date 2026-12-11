import type { RequestHandler } from "express";
import { getEmailSettingsEnvironment } from "../email/email-environment.js";
import {
  adminIdParamsSchema,
  adminMemberParamsSchema,
  adminTicketListQuerySchema,
  adminUserListQuerySchema,
  createAdminUserSchema,
  createTeamSchema,
  mailboxStatusSchema,
  overviewQuerySchema,
  reportQuerySchema,
  resetUserPasswordSchema,
  teamListQuerySchema,
  teamMemberSchema,
  updateAdminUserSchema,
  updateRoutingSchema,
  updateTeamSchema,
} from "../lib/admin-validation.js";
import { requireTenantContext } from "../lib/tenant-context.js";
import { parseBody } from "../lib/validation.js";
import {
  createAdminUser,
  getAdminOverview,
  getAdminReports,
  getAdminUser,
  getRoleOverview,
  listAdminTickets,
  listAdminUsers,
  resetUserPassword,
  saveRoutingSettings,
  updateAdminUser,
} from "../services/admin.service.js";
import {
  getAdminMailbox,
  setMailboxEnabled,
  testEmailProvider,
} from "../services/email-config.service.js";
import { getRoutingSettings } from "../services/routing.service.js";
import {
  addTeamMember,
  createTeam,
  getTeam,
  listTeams,
  removeTeamMember,
  updateTeam,
} from "../services/team.service.js";
import { unassignTicket } from "../services/ticket.service.js";

/** GET /api/admin/overview */
export const getAdminOverviewHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const query = parseBody(overviewQuerySchema, req.query, "Query parameters");
  res.status(200).json(await getAdminOverview(actor, query));
};

/** GET /api/admin/reports */
export const getAdminReportsHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const query = parseBody(reportQuerySchema, req.query, "Query parameters");
  res.status(200).json(await getAdminReports(actor, query));
};

/** GET /api/admin/roles */
export const getRoleOverviewHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  res.status(200).json(await getRoleOverview(actor));
};

/** GET /api/admin/users */
export const listAdminUsersHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const query = parseBody(adminUserListQuerySchema, req.query, "Query parameters");
  res.status(200).json(await listAdminUsers(actor, query));
};

/** POST /api/admin/users */
export const createAdminUserHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const input = parseBody(createAdminUserSchema, req.body);
  res.status(201).json(await createAdminUser(actor, input));
};

/** GET /api/admin/users/:id */
export const getAdminUserHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(adminIdParamsSchema, req.params, "Route parameters");
  res.status(200).json(await getAdminUser(actor, id));
};

/** PATCH /api/admin/users/:id */
export const updateAdminUserHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(adminIdParamsSchema, req.params, "Route parameters");
  const input = parseBody(updateAdminUserSchema, req.body);
  res.status(200).json(await updateAdminUser(actor, id, input));
};

/** POST /api/admin/users/:id/password */
export const resetUserPasswordHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(adminIdParamsSchema, req.params, "Route parameters");
  const { password } = parseBody(resetUserPasswordSchema, req.body);
  res.status(200).json(await resetUserPassword(actor, id, password));
};

/** GET /api/admin/teams */
export const listTeamsHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const query = parseBody(teamListQuerySchema, req.query, "Query parameters");
  res.status(200).json(await listTeams(actor, query));
};

/** POST /api/admin/teams */
export const createTeamHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const input = parseBody(createTeamSchema, req.body);
  res.status(201).json(await createTeam(actor, input));
};

/** GET /api/admin/teams/:id */
export const getTeamHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(adminIdParamsSchema, req.params, "Route parameters");
  res.status(200).json(await getTeam(actor, id));
};

/** PATCH /api/admin/teams/:id */
export const updateTeamHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(adminIdParamsSchema, req.params, "Route parameters");
  const input = parseBody(updateTeamSchema, req.body);
  res.status(200).json(await updateTeam(actor, id, input));
};

/** POST /api/admin/teams/:id/members */
export const addTeamMemberHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(adminIdParamsSchema, req.params, "Route parameters");
  const { agentId } = parseBody(teamMemberSchema, req.body);
  res.status(200).json(await addTeamMember(actor, id, agentId));
};

/** DELETE /api/admin/teams/:id/members/:agentId */
export const removeTeamMemberHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id, agentId } = parseBody(adminMemberParamsSchema, req.params, "Route parameters");
  res.status(200).json(await removeTeamMember(actor, id, agentId));
};

/** GET /api/admin/mailboxes */
export const getMailboxHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  res.status(200).json(await getAdminMailbox(actor, getEmailSettingsEnvironment()));
};

/** PATCH /api/admin/mailboxes */
export const updateMailboxHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { enabled } = parseBody(mailboxStatusSchema, req.body);
  res.status(200).json(await setMailboxEnabled(actor, enabled, getEmailSettingsEnvironment()));
};

/** POST /api/admin/mailboxes/test */
export const testMailboxHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  res.status(200).json(await testEmailProvider(actor, getEmailSettingsEnvironment()));
};

/** GET /api/admin/routing */
export const getRoutingHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  res.status(200).json(await getRoutingSettings(actor));
};

/** PUT /api/admin/routing */
export const updateRoutingHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const input = parseBody(updateRoutingSchema, req.body);
  res.status(200).json(await saveRoutingSettings(actor, input));
};

/** GET /api/admin/tickets */
export const listAdminTicketsHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const query = parseBody(adminTicketListQuerySchema, req.query, "Query parameters");
  res.status(200).json(await listAdminTickets(actor, query));
};

/** PATCH /api/admin/tickets/:id/unassign */
export const unassignTicketHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(adminIdParamsSchema, req.params, "Route parameters");
  res.status(200).json(await unassignTicket(actor, id));
};
