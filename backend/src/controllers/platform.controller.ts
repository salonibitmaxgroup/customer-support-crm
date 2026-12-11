import type { RequestHandler } from "express";
import { requireSuperAdmin } from "../lib/platform-context.js";
import {
  createPlatformAdministratorSchema,
  createPlatformTenantSchema,
  platformAdministratorListQuerySchema,
  platformAuditLogListQuerySchema,
  platformTenantIdParamsSchema,
  platformTenantListQuerySchema,
  platformUserIdParamsSchema,
  platformUserListQuerySchema,
  updatePlatformAdministratorSchema,
  updatePlatformTenantSchema,
} from "../lib/platform-validation.js";
import { parseBody } from "../lib/validation.js";
import {
  createPlatformAdministrator,
  createPlatformTenant,
  getPlatformStats,
  getPlatformTenant,
  getPlatformUser,
  listPlatformAdministrators,
  listPlatformAuditLogs,
  listPlatformTenants,
  listPlatformUsers,
  reactivatePlatformTenant,
  suspendPlatformTenant,
  updatePlatformAdministrator,
  updatePlatformTenant,
} from "../services/platform.service.js";

/** GET /api/platform/stats */
export const getPlatformStatsHandler: RequestHandler = async (req, res) => {
  const actor = requireSuperAdmin(req);
  res.status(200).json(await getPlatformStats(actor));
};

/** GET /api/platform/tenants */
export const listPlatformTenantsHandler: RequestHandler = async (req, res) => {
  const actor = requireSuperAdmin(req);
  const query = parseBody(platformTenantListQuerySchema, req.query, "Query parameters");
  res.status(200).json(await listPlatformTenants(actor, query));
};

/** POST /api/platform/tenants */
export const createPlatformTenantHandler: RequestHandler = async (req, res) => {
  const actor = requireSuperAdmin(req);
  const input = parseBody(createPlatformTenantSchema, req.body);
  res.status(201).json(await createPlatformTenant(actor, input));
};

/** GET /api/platform/tenants/:id */
export const getPlatformTenantHandler: RequestHandler = async (req, res) => {
  const actor = requireSuperAdmin(req);
  const { id } = parseBody(platformTenantIdParamsSchema, req.params, "Route parameters");
  res.status(200).json(await getPlatformTenant(actor, id));
};

/** PATCH /api/platform/tenants/:id */
export const updatePlatformTenantHandler: RequestHandler = async (req, res) => {
  const actor = requireSuperAdmin(req);
  const { id } = parseBody(platformTenantIdParamsSchema, req.params, "Route parameters");
  const input = parseBody(updatePlatformTenantSchema, req.body);
  res.status(200).json(await updatePlatformTenant(actor, id, input));
};

/** POST /api/platform/tenants/:id/suspend */
export const suspendPlatformTenantHandler: RequestHandler = async (req, res) => {
  const actor = requireSuperAdmin(req);
  const { id } = parseBody(platformTenantIdParamsSchema, req.params, "Route parameters");
  res.status(200).json(await suspendPlatformTenant(actor, id));
};

/** POST /api/platform/tenants/:id/reactivate */
export const reactivatePlatformTenantHandler: RequestHandler = async (req, res) => {
  const actor = requireSuperAdmin(req);
  const { id } = parseBody(platformTenantIdParamsSchema, req.params, "Route parameters");
  res.status(200).json(await reactivatePlatformTenant(actor, id));
};

/** GET /api/platform/administrators */
export const listPlatformAdministratorsHandler: RequestHandler = async (req, res) => {
  const actor = requireSuperAdmin(req);
  const query = parseBody(platformAdministratorListQuerySchema, req.query, "Query parameters");
  res.status(200).json(await listPlatformAdministrators(actor, query));
};

/** POST /api/platform/administrators */
export const createPlatformAdministratorHandler: RequestHandler = async (req, res) => {
  const actor = requireSuperAdmin(req);
  const input = parseBody(createPlatformAdministratorSchema, req.body);
  res.status(201).json(await createPlatformAdministrator(actor, input));
};

/** PATCH /api/platform/administrators/:id */
export const updatePlatformAdministratorHandler: RequestHandler = async (req, res) => {
  const actor = requireSuperAdmin(req);
  const { id } = parseBody(platformUserIdParamsSchema, req.params, "Route parameters");
  const input = parseBody(updatePlatformAdministratorSchema, req.body);
  res.status(200).json(await updatePlatformAdministrator(actor, id, input));
};

/** GET /api/platform/users */
export const listPlatformUsersHandler: RequestHandler = async (req, res) => {
  const actor = requireSuperAdmin(req);
  const query = parseBody(platformUserListQuerySchema, req.query, "Query parameters");
  res.status(200).json(await listPlatformUsers(actor, query));
};

/** GET /api/platform/users/:id */
export const getPlatformUserHandler: RequestHandler = async (req, res) => {
  const actor = requireSuperAdmin(req);
  const { id } = parseBody(platformUserIdParamsSchema, req.params, "Route parameters");
  res.status(200).json(await getPlatformUser(actor, id));
};

/** GET /api/platform/audit-logs */
export const listPlatformAuditLogsHandler: RequestHandler = async (req, res) => {
  const actor = requireSuperAdmin(req);
  const query = parseBody(platformAuditLogListQuerySchema, req.query, "Query parameters");
  res.status(200).json(await listPlatformAuditLogs(actor, query));
};