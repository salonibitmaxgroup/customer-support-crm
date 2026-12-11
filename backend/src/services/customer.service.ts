import { hashPassword, type TenantUserContext } from "@crm/auth";
import type { CustomerResponse, PaginatedCustomersResponse } from "@crm/contracts";
import { ACTIVITY_ACTION, ACTIVITY_ENTITY_TYPE, USER_ROLE, USER_STATUS, UserModel } from "@crm/database";
import { HttpError } from "../lib/http-error.js";
import { toCustomerResponse } from "../lib/serialize-customer.js";
import type {
  CreateCustomerBody,
  CustomerListQueryInput,
  UpdateCustomerBody,
} from "../lib/customer-validation.js";
import { recordActivity } from "./activity.service.js";
import { disconnectUser, publishDirectoryChanged } from "../realtime/publisher.js";

/**
 * Mongoose casts string ids in queries, but its filter types expect ObjectId.
 * The cast is limited to query filters built only from validated input and
 * the authenticated context.
 */
type UserFilter = Parameters<typeof UserModel.findOne>[0];

const asUserFilter = (filter: Record<string, unknown>): UserFilter =>
  filter as unknown as UserFilter;

const notFound = (): HttpError => new HttpError(404, "NOT_FOUND", "Customer not found");
const forbidden = (): HttpError =>
  new HttpError(403, "FORBIDDEN", "Only an admin can manage customers");
const emailInUse = (): HttpError =>
  new HttpError(409, "EMAIL_IN_USE", "This email is already in use in this company");

/** Only a tenant ADMIN may manage customers. */
function requireCustomerAdmin(actor: TenantUserContext): void {
  if (actor.role !== USER_ROLE.ADMIN) throw forbidden();
}

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  (error as { code?: unknown }).code === 11000;

/** Escape user text before it is used inside a regular expression. */
const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function createCustomer(
  actor: TenantUserContext,
  input: CreateCustomerBody,
): Promise<CustomerResponse> {
  requireCustomerAdmin(actor);

  // Friendly duplicate check. The unique tenant index is the final guard.
  const existing = await UserModel.findOne(
    asUserFilter({ tenantId: actor.tenantId, email: input.email }),
  );
  if (existing) throw emailInUse();

  const passwordHash = await hashPassword(input.password);

  try {
    const customer = await UserModel.create({
      name: input.name,
      email: input.email,
      passwordHash,
      // The server assigns the role and the tenant. The client cannot.
      role: USER_ROLE.CUSTOMER,
      status: USER_STATUS.ACTIVE,
      tenantId: actor.tenantId,
    });

    await recordActivity({
      actor,
      entityType: ACTIVITY_ENTITY_TYPE.CUSTOMER,
      entityId: customer._id,
      action: ACTIVITY_ACTION.CUSTOMER_CREATED,
      description: "Customer created",
    });
    publishDirectoryChanged(actor.tenantId, "customer", "created", customer._id.toString());

    return toCustomerResponse(customer);
  } catch (error) {
    if (isDuplicateKeyError(error)) throw emailInUse();
    throw error;
  }
}

export async function listCustomers(
  actor: TenantUserContext,
  query: CustomerListQueryInput,
): Promise<PaginatedCustomersResponse> {
  requireCustomerAdmin(actor);

  // Every query starts with the authenticated tenant and the customer role.
  const filter: Record<string, unknown> = {
    tenantId: actor.tenantId,
    role: USER_ROLE.CUSTOMER,
  };

  if (query.status) filter.status = query.status;
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ name: pattern }, { email: pattern }];
  }

  const { page, limit } = query;
  const [customers, total] = await Promise.all([
    UserModel.find(asUserFilter(filter))
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    UserModel.countDocuments(asUserFilter(filter)),
  ]);

  return {
    items: customers.map((customer) => toCustomerResponse(customer)),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

export async function getCustomer(
  actor: TenantUserContext,
  customerId: string,
): Promise<CustomerResponse> {
  requireCustomerAdmin(actor);

  const customer = await UserModel.findOne(
    asUserFilter({ _id: customerId, tenantId: actor.tenantId, role: USER_ROLE.CUSTOMER }),
  );
  // Same response for missing and other-tenant customers.
  if (!customer) throw notFound();
  return toCustomerResponse(customer);
}

export async function updateCustomer(
  actor: TenantUserContext,
  customerId: string,
  input: UpdateCustomerBody,
): Promise<CustomerResponse> {
  requireCustomerAdmin(actor);

  // Load the current values to compare and to keep the update tenant-scoped.
  const current = await UserModel.findOne(
    asUserFilter({ _id: customerId, tenantId: actor.tenantId, role: USER_ROLE.CUSTOMER }),
  );
  if (!current) throw notFound();

  if (input.email !== undefined && input.email !== current.email) {
    const existing = await UserModel.findOne(
      asUserFilter({
        tenantId: actor.tenantId,
        email: input.email,
        _id: { $ne: customerId },
      }),
    );
    if (existing) throw emailInUse();
  }

  try {
    const customer = await UserModel.findOneAndUpdate(
      asUserFilter({ _id: customerId, tenantId: actor.tenantId, role: USER_ROLE.CUSTOMER }),
      { $set: input },
      { new: true, runValidators: true },
    );
    if (!customer) throw notFound();

    // Only real changes are audited.
    const changes = (["name", "email", "status"] as const)
      .filter((field) => input[field] !== undefined && input[field] !== current[field])
      .map((field) => ({
        field,
        from: String(current[field] ?? ""),
        to: String(input[field] ?? ""),
      }));
    if (changes.length > 0) {
      await recordActivity({
        actor,
        entityType: ACTIVITY_ENTITY_TYPE.CUSTOMER,
        entityId: customer._id,
        action: ACTIVITY_ACTION.CUSTOMER_UPDATED,
        description: "Customer updated",
        changes,
      });
      const action =
        input.status === USER_STATUS.SUSPENDED
          ? "deactivated"
          : input.status === USER_STATUS.ACTIVE
            ? "activated"
            : "updated";
      publishDirectoryChanged(actor.tenantId, "customer", action, customer._id.toString());
    }
    if (input.status === USER_STATUS.SUSPENDED) disconnectUser(customer._id.toString());

    return toCustomerResponse(customer);
  } catch (error) {
    if (isDuplicateKeyError(error)) throw emailInUse();
    throw error;
  }
}

/** Soft delete: keep the record and the history, deactivate the login. */
export async function deactivateCustomer(
  actor: TenantUserContext,
  customerId: string,
): Promise<CustomerResponse> {
  requireCustomerAdmin(actor);

  const current = await UserModel.findOne(
    asUserFilter({ _id: customerId, tenantId: actor.tenantId, role: USER_ROLE.CUSTOMER }),
  );
  if (!current) throw notFound();

  // Already suspended: nothing to change and nothing to audit.
  if (current.status === USER_STATUS.SUSPENDED) return toCustomerResponse(current);

  const customer = await UserModel.findOneAndUpdate(
    asUserFilter({ _id: customerId, tenantId: actor.tenantId, role: USER_ROLE.CUSTOMER }),
    { $set: { status: USER_STATUS.SUSPENDED } },
    { new: true, runValidators: true },
  );
  if (!customer) throw notFound();

  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.CUSTOMER,
    entityId: customer._id,
    action: ACTIVITY_ACTION.CUSTOMER_DEACTIVATED,
    description: "Customer deactivated",
    changes: [{ field: "status", from: current.status, to: USER_STATUS.SUSPENDED }],
  });

  // A deactivated account must not keep an authorized realtime connection.
  disconnectUser(customer._id.toString());
  publishDirectoryChanged(actor.tenantId, "customer", "deactivated", customer._id.toString());

  return toCustomerResponse(customer);
}



