import type { RequestHandler } from "express";
import { requireTenantContext } from "../lib/tenant-context.js";
import {
  createCustomerSchema,
  customerIdParamsSchema,
  customerListQuerySchema,
  updateCustomerSchema,
} from "../lib/customer-validation.js";
import { parseBody } from "../lib/validation.js";
import {
  createCustomer,
  deactivateCustomer,
  getCustomer,
  listCustomers,
  updateCustomer,
} from "../services/customer.service.js";

/** POST /api/customers */
export const createCustomerHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const input = parseBody(createCustomerSchema, req.body);
  res.status(201).json(await createCustomer(actor, input));
};

/** GET /api/customers */
export const listCustomersHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const query = parseBody(customerListQuerySchema, req.query, "Query parameters");
  res.status(200).json(await listCustomers(actor, query));
};

/** GET /api/customers/:id */
export const getCustomerHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(customerIdParamsSchema, req.params, "Route parameters");
  res.status(200).json(await getCustomer(actor, id));
};

/** PATCH /api/customers/:id */
export const updateCustomerHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(customerIdParamsSchema, req.params, "Route parameters");
  const input = parseBody(updateCustomerSchema, req.body);
  res.status(200).json(await updateCustomer(actor, id, input));
};

/** DELETE /api/customers/:id (soft deactivation) */
export const deleteCustomerHandler: RequestHandler = async (req, res) => {
  const actor = requireTenantContext(req);
  const { id } = parseBody(customerIdParamsSchema, req.params, "Route parameters");
  res.status(200).json(await deactivateCustomer(actor, id));
};
