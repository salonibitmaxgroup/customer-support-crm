import { hashPassword, type SuperAdminContext } from "@crm/auth";
import type {
  PaginatedAdministratorsResponse,
  PaginatedPlatformAuditLogsResponse,
  PaginatedPlatformUsersResponse,
  PaginatedTenantsResponse,
  PlatformAdministratorSummary,
  PlatformStatsResponse,
  PlatformTenantDetailResponse,
  PlatformTenantSummary,
  PlatformUserDetailResponse,
} from "@crm/contracts";
import {
  PLATFORM_AUDIT_ACTION,
  PlatformAuditModel,
  TENANT_STATUS,
  TICKET_STATUS,
  TenantModel,
  TicketModel,
  USER_ROLE,
  USER_STATUS,
  UserModel,
  type PlatformAuditAction,
  type PlatformAuditChange,
  type TenantDocument,
  type TenantStatus,
  type UserDocument,
  type UserStatus,
} from "@crm/database";
import { HttpError } from "../lib/http-error.js";
import {
  toAdministratorSummary,
  toPlatformAuditLog,
  toPlatformUserSummary,
  toTenantSummary,
  type SerializableTenantRef,
} from "../lib/serialize-platform.js";
import type {
  CreatePlatformAdministratorBody,
  CreatePlatformTenantBody,
  PlatformAdministratorListQueryInput,
  PlatformAuditLogListQueryInput,
  PlatformTenantListQueryInput,
  PlatformUserListQueryInput,
  UpdatePlatformAdministratorBody,
  UpdatePlatformTenantBody,
} from "../lib/platform-validation.js";
import { normalizeObjectId } from "../lib/object-id.js";
import { disconnectUser, publishDirectoryChanged } from "../realtime/publisher.js";

/**
 * Mongoose casts string ids in queries, but its filter types expect ObjectId.
 * The cast is limited to filters built from validated input and verified
 * platform context.
 */
type TenantFilter = Parameters<typeof TenantModel.findOne>[0];
type UserFilter = Parameters<typeof UserModel.findOne>[0];
type AuditFilter = Parameters<typeof PlatformAuditModel.find>[0];

const asTenantFilter = (filter: Record<string, unknown>): TenantFilter =>
  filter as unknown as TenantFilter;
const asUserFilter = (filter: Record<string, unknown>): UserFilter =>
  filter as unknown as UserFilter;
const asAuditFilter = (filter: Record<string, unknown>): AuditFilter =>
  filter as unknown as AuditFilter;

const notFound = (message: string): HttpError => new HttpError(404, "NOT_FOUND", message);
const emailInUse = (): HttpError =>
  new HttpError(409, "EMAIL_IN_USE", "This email is already in use in this company");
const slugInUse = (): HttpError =>
  new HttpError(409, "SLUG_IN_USE", "This company slug is already in use");

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  (error as { code?: unknown }).code === 11000;

/** Escape user text before it is used inside a regular expression. */
const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Defense in depth: the route middleware already requires SUPER_ADMIN, and
 * the service refuses any other verified context too.
 */
function assertSuperAdmin(actor: SuperAdminContext): void {
  if (actor.role !== "SUPER_ADMIN") {
    throw new HttpError(403, "FORBIDDEN", "Super Admin access required");
  }
}

interface RecordPlatformAuditInput {
  actor: SuperAdminContext;
  action: PlatformAuditAction;
  targetType: "TENANT" | "USER" | "PLATFORM";
  targetId: { toString(): string };
  tenantId?: { toString(): string };
  description: string;
  changes?: PlatformAuditChange[];
}

/**
 * Append one immutable platform audit record.
 *
 * MongoDB runs standalone here, so there are no multi-document transactions.
 * Callers write the audit entry after the data change and await it.
 */
async function recordPlatformAudit(input: RecordPlatformAuditInput): Promise<void> {
  await PlatformAuditModel.create({
    actorId: input.actor.userId,
    actorRole: input.actor.role,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId.toString(),
    tenantId: input.tenantId?.toString(),
    description: input.description,
    changes: input.changes,
  });
}

/** Load the companies referenced by a page of users in one query. */
async function loadTenantMap(ids: unknown[]): Promise<Map<string, SerializableTenantRef>> {
  const unique = [...new Set(ids.map((id) => normalizeObjectId(id)).filter((id) => id !== undefined))];
  if (unique.length === 0) return new Map();

  const tenants = await TenantModel.find(asTenantFilter({ _id: { $in: unique } })).select(
    "name slug",
  );
  return new Map(
    tenants.map((tenant) => [
      tenant._id.toString(),
      { _id: tenant._id, name: tenant.name, slug: tenant.slug },
    ]),
  );
}

// ---------------------------------------------------------------- Dashboard

export async function getPlatformStats(actor: SuperAdminContext): Promise<PlatformStatsResponse> {
  assertSuperAdmin(actor);

  const [
    companyTotal,
    companyActive,
    companySuspended,
    userTotal,
    administrators,
    agents,
    customers,
    superAdmins,
    ticketTotal,
    openTickets,
    resolvedTickets,
  ] = await Promise.all([
    TenantModel.countDocuments(),
    TenantModel.countDocuments(asTenantFilter({ status: TENANT_STATUS.ACTIVE })),
    TenantModel.countDocuments(asTenantFilter({ status: TENANT_STATUS.SUSPENDED })),
    UserModel.countDocuments(),
    UserModel.countDocuments(asUserFilter({ role: USER_ROLE.ADMIN })),
    UserModel.countDocuments(asUserFilter({ role: USER_ROLE.AGENT })),
    UserModel.countDocuments(asUserFilter({ role: USER_ROLE.CUSTOMER })),
    UserModel.countDocuments(asUserFilter({ role: USER_ROLE.SUPER_ADMIN })),
    TicketModel.countDocuments(),
    // Open means still unresolved, including closed tickets.
    TicketModel.countDocuments({
      status: { $nin: [TICKET_STATUS.RESOLVED, TICKET_STATUS.CLOSED] },
    }),
    TicketModel.countDocuments({ status: TICKET_STATUS.RESOLVED }),
  ]);

  return {
    companies: { total: companyTotal, active: companyActive, suspended: companySuspended },
    users: {
      total: userTotal,
      administrators,
      agents,
      customers,
      superAdmins,
    },
    tickets: { total: ticketTotal, open: openTickets, resolved: resolvedTickets },
  };
}

// ----------------------------------------------------------------- Companies

export async function listPlatformTenants(
  actor: SuperAdminContext,
  query: PlatformTenantListQueryInput,
): Promise<PaginatedTenantsResponse> {
  assertSuperAdmin(actor);

  const filter: Record<string, unknown> = {};
  if (query.status) filter.status = query.status;
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ name: pattern }, { slug: pattern }];
  }

  const { page, limit } = query;
  const [tenants, total] = await Promise.all([
    TenantModel.find(asTenantFilter(filter))
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    TenantModel.countDocuments(asTenantFilter(filter)),
  ]);

  return {
    items: tenants.map((tenant) => toTenantSummary(tenant)),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

export async function getPlatformTenant(
  actor: SuperAdminContext,
  tenantId: string,
): Promise<PlatformTenantDetailResponse> {
  assertSuperAdmin(actor);

  const tenant = await TenantModel.findById(tenantId);
  if (!tenant) throw notFound("Company not found");

  const [users, administrators, agents, customers, tickets] = await Promise.all([
    UserModel.countDocuments(asUserFilter({ tenantId: tenant._id })),
    UserModel.countDocuments(asUserFilter({ tenantId: tenant._id, role: USER_ROLE.ADMIN })),
    UserModel.countDocuments(asUserFilter({ tenantId: tenant._id, role: USER_ROLE.AGENT })),
    UserModel.countDocuments(asUserFilter({ tenantId: tenant._id, role: USER_ROLE.CUSTOMER })),
    TicketModel.countDocuments({ tenantId: tenant._id }),
  ]);

  return {
    tenant: toTenantSummary(tenant),
    counts: {
      users,
      administrators,
      agents,
      customers,
      tickets,
    },
  };
}

/** Create the user document only. Callers write the audit record. */
async function createAdministratorDocument(
  tenant: TenantDocument,
  input: { name: string; email: string; password: string },
): Promise<UserDocument> {
  // Friendly duplicate check. The unique tenant index is the final guard.
  const existing = await UserModel.findOne(
    asUserFilter({ tenantId: tenant._id, email: input.email }),
  );
  if (existing) throw emailInUse();

  const passwordHash = await hashPassword(input.password);

  try {
    return await UserModel.create({
      name: input.name,
      email: input.email,
      passwordHash,
      // The server assigns the role and the company. The client cannot.
      role: USER_ROLE.ADMIN,
      status: USER_STATUS.ACTIVE,
      tenantId: tenant._id,
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) throw emailInUse();
    throw error;
  }
}

export async function createPlatformTenant(
  actor: SuperAdminContext,
  input: CreatePlatformTenantBody,
): Promise<PlatformTenantSummary> {
  assertSuperAdmin(actor);

  const existing = await TenantModel.findOne(asTenantFilter({ slug: input.slug }));
  if (existing) throw slugInUse();

  let tenant: TenantDocument;
  try {
    tenant = await TenantModel.create({ name: input.name, slug: input.slug });
  } catch (error) {
    if (isDuplicateKeyError(error)) throw slugInUse();
    throw error;
  }

  let createdAdmin: UserDocument | undefined;
  try {
    if (input.admin) {
      createdAdmin = await createAdministratorDocument(tenant, input.admin);
    }

    if (createdAdmin) {
      await recordPlatformAudit({
        actor,
        action: PLATFORM_AUDIT_ACTION.COMPANY_ADMIN_CREATED,
        targetType: "USER",
        targetId: createdAdmin._id,
        tenantId: tenant._id,
        description: `First administrator created for ${tenant.name}`,
        changes: [{ field: "email", to: createdAdmin.email }],
      });
    }

    await recordPlatformAudit({
      actor,
      action: PLATFORM_AUDIT_ACTION.COMPANY_CREATED,
      targetType: "TENANT",
      targetId: tenant._id,
      tenantId: tenant._id,
      description: `Company "${tenant.name}" created`,
      changes: [{ field: "slug", to: tenant.slug }],
    });
  } catch (error) {
    // MongoDB runs standalone, so compensate the partial writes manually.
    if (createdAdmin) {
      await UserModel.deleteOne(asUserFilter({ _id: createdAdmin._id })).catch(() => undefined);
    }
    await TenantModel.deleteOne(asTenantFilter({ _id: tenant._id })).catch(() => undefined);
    throw error;
  }

  return toTenantSummary(tenant);
}

export async function updatePlatformTenant(
  actor: SuperAdminContext,
  tenantId: string,
  input: UpdatePlatformTenantBody,
): Promise<PlatformTenantSummary> {
  assertSuperAdmin(actor);

  const tenant = await TenantModel.findById(tenantId);
  if (!tenant) throw notFound("Company not found");

  if (input.slug !== undefined && input.slug !== tenant.slug) {
    const existing = await TenantModel.findOne(
      asTenantFilter({ slug: input.slug, _id: { $ne: tenant._id } }),
    );
    if (existing) throw slugInUse();
  }

  const changes: PlatformAuditChange[] = (["name", "slug"] as const)
    .filter((field) => input[field] !== undefined && input[field] !== tenant[field])
    .map((field) => ({
      field,
      from: String(tenant[field] ?? ""),
      to: String(input[field] ?? ""),
    }));
  if (changes.length === 0) return toTenantSummary(tenant);

  try {
    const updated = await TenantModel.findByIdAndUpdate(
      tenantId,
      { $set: input },
      { new: true, runValidators: true },
    );
    if (!updated) throw notFound("Company not found");

    await recordPlatformAudit({
      actor,
      action: PLATFORM_AUDIT_ACTION.COMPANY_UPDATED,
      targetType: "TENANT",
      targetId: updated._id,
      tenantId: updated._id,
      description: `Company "${updated.name}" updated`,
      changes,
    });

    return toTenantSummary(updated);
  } catch (error) {
    if (isDuplicateKeyError(error)) throw slugInUse();
    throw error;
  }
}

async function setTenantStatus(
  actor: SuperAdminContext,
  tenantId: string,
  status: TenantStatus,
): Promise<PlatformTenantSummary> {
  assertSuperAdmin(actor);

  const tenant = await TenantModel.findById(tenantId);
  if (!tenant) throw notFound("Company not found");
  if (tenant.status === status) return toTenantSummary(tenant);

  const updated = await TenantModel.findByIdAndUpdate(
    tenantId,
    { $set: { status } },
    { new: true, runValidators: true },
  );
  if (!updated) throw notFound("Company not found");

  await recordPlatformAudit({
    actor,
    action:
      status === TENANT_STATUS.SUSPENDED
        ? PLATFORM_AUDIT_ACTION.COMPANY_SUSPENDED
        : PLATFORM_AUDIT_ACTION.COMPANY_REACTIVATED,
    targetType: "TENANT",
    targetId: updated._id,
    tenantId: updated._id,
    description:
      status === TENANT_STATUS.SUSPENDED
        ? `Company "${updated.name}" suspended`
        : `Company "${updated.name}" reactivated`,
    changes: [{ field: "status", from: tenant.status, to: status }],
  });

  return toTenantSummary(updated);
}

export function suspendPlatformTenant(
  actor: SuperAdminContext,
  tenantId: string,
): Promise<PlatformTenantSummary> {
  return setTenantStatus(actor, tenantId, TENANT_STATUS.SUSPENDED);
}

export function reactivatePlatformTenant(
  actor: SuperAdminContext,
  tenantId: string,
): Promise<PlatformTenantSummary> {
  return setTenantStatus(actor, tenantId, TENANT_STATUS.ACTIVE);
}

// ------------------------------------------------------------ Administrators

export async function listPlatformAdministrators(
  actor: SuperAdminContext,
  query: PlatformAdministratorListQueryInput,
): Promise<PaginatedAdministratorsResponse> {
  assertSuperAdmin(actor);

  const filter: Record<string, unknown> = { role: USER_ROLE.ADMIN };
  if (query.tenantId) filter.tenantId = query.tenantId;
  if (query.status) filter.status = query.status;

  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    const matchingTenants = await TenantModel.find(
      asTenantFilter({ $or: [{ name: pattern }, { slug: pattern }] }),
    ).select("_id");
    filter.$or = [
      { name: pattern },
      { email: pattern },
      { tenantId: { $in: matchingTenants.map((tenant) => tenant._id) } },
    ];
  }

  const { page, limit } = query;
  const [administrators, total] = await Promise.all([
    UserModel.find(asUserFilter(filter))
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    UserModel.countDocuments(asUserFilter(filter)),
  ]);

  const tenants = await loadTenantMap(administrators.map((admin) => admin.tenantId));

  return {
    items: administrators.map((admin) =>
      toAdministratorSummary(admin, tenants.get(normalizeObjectId(admin.tenantId) ?? "")),
    ),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

export async function createPlatformAdministrator(
  actor: SuperAdminContext,
  input: CreatePlatformAdministratorBody,
): Promise<PlatformAdministratorSummary> {
  assertSuperAdmin(actor);

  // The company comes from the database, never from the request payload.
  const tenant = await TenantModel.findById(input.tenantId);
  if (!tenant) throw notFound("Company not found");

  const admin = await createAdministratorDocument(tenant, input);

  await recordPlatformAudit({
    actor,
    action: PLATFORM_AUDIT_ACTION.COMPANY_ADMIN_CREATED,
    targetType: "USER",
    targetId: admin._id,
    tenantId: tenant._id,
    description: `Administrator created for ${tenant.name}`,
    changes: [{ field: "email", to: admin.email }],
  });

  return toAdministratorSummary(admin, tenant);
}

export async function updatePlatformAdministrator(
  actor: SuperAdminContext,
  userId: string,
  input: UpdatePlatformAdministratorBody,
): Promise<PlatformAdministratorSummary> {
  assertSuperAdmin(actor);

  // The role filter keeps a Super Admin account out of reach.
  const current = await UserModel.findOne(
    asUserFilter({ _id: userId, role: USER_ROLE.ADMIN }),
  );
  if (!current) throw notFound("Company administrator not found");

  const status: UserStatus = input.status;
  if (current.status === status) {
    const currentTenantId = normalizeObjectId(current.tenantId);
    const tenant = currentTenantId ? await TenantModel.findById(currentTenantId) : null;
    return toAdministratorSummary(current, tenant ?? undefined);
  }

  const updated = await UserModel.findOneAndUpdate(
    asUserFilter({ _id: userId, role: USER_ROLE.ADMIN }),
    { $set: { status } },
    { new: true, runValidators: true },
  );
  if (!updated) throw notFound("Company administrator not found");

  const updatedTenantId = normalizeObjectId(updated.tenantId);
  const tenant = updatedTenantId ? await TenantModel.findById(updatedTenantId) : null;

  if (status === USER_STATUS.SUSPENDED) {
    // A deactivated account must not keep an authorized realtime connection.
    disconnectUser(updated._id.toString());
  }

  await recordPlatformAudit({
    actor,
    action:
      status === USER_STATUS.SUSPENDED
        ? PLATFORM_AUDIT_ACTION.COMPANY_ADMIN_DEACTIVATED
        : PLATFORM_AUDIT_ACTION.COMPANY_ADMIN_ACTIVATED,
    targetType: "USER",
    targetId: updated._id,
    tenantId: updated.tenantId ?? undefined,
    description:
      status === USER_STATUS.SUSPENDED
        ? `Administrator ${updated.email} deactivated`
        : `Administrator ${updated.email} activated`,
    changes: [{ field: "status", from: current.status, to: status }],
  });

  if (updatedTenantId) {
    publishDirectoryChanged(
      updatedTenantId,
      "user",
      status === USER_STATUS.SUSPENDED ? "deactivated" : "activated",
      updated._id.toString(),
    );
  }

  return toAdministratorSummary(updated, tenant ?? undefined);
}

// -------------------------------------------------------------- Platform users

export async function listPlatformUsers(
  actor: SuperAdminContext,
  query: PlatformUserListQueryInput,
): Promise<PaginatedPlatformUsersResponse> {
  assertSuperAdmin(actor);

  const filter: Record<string, unknown> = {};
  if (query.role) filter.role = query.role;
  if (query.tenantId) filter.tenantId = query.tenantId;
  if (query.status) filter.status = query.status;
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ name: pattern }, { email: pattern }];
  }

  const { page, limit } = query;
  const [users, total] = await Promise.all([
    UserModel.find(asUserFilter(filter))
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    UserModel.countDocuments(asUserFilter(filter)),
  ]);

  const tenants = await loadTenantMap(users.map((user) => user.tenantId));

  return {
    items: users.map((user) =>
      toPlatformUserSummary(user, tenants.get(normalizeObjectId(user.tenantId) ?? "")),
    ),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

export async function getPlatformUser(
  actor: SuperAdminContext,
  userId: string,
): Promise<PlatformUserDetailResponse> {
  assertSuperAdmin(actor);

  const user = await UserModel.findById(userId);
  if (!user) throw notFound("User not found");

  const tenantId = normalizeObjectId(user.tenantId);
  const tenant = tenantId ? await TenantModel.findById(tenantId) : null;

  return { user: toPlatformUserSummary(user, tenant ?? undefined) };
}

// ---------------------------------------------------------------- Audit logs

export async function listPlatformAuditLogs(
  actor: SuperAdminContext,
  query: PlatformAuditLogListQueryInput,
): Promise<PaginatedPlatformAuditLogsResponse> {
  assertSuperAdmin(actor);

  const filter: Record<string, unknown> = {};
  if (query.action) filter.action = query.action;
  if (query.tenantId) filter.tenantId = query.tenantId;

  const { page, limit } = query;
  const [entries, total] = await Promise.all([
    PlatformAuditModel.find(asAuditFilter(filter))
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    PlatformAuditModel.countDocuments(asAuditFilter(filter)),
  ]);

  const actorIds = [...new Set(entries.map((entry) => entry.actorId.toString()))];
  const [actors, tenants] = await Promise.all([
    actorIds.length > 0
      ? UserModel.find(asUserFilter({ _id: { $in: actorIds } })).select("name role")
      : Promise.resolve([]),
    loadTenantMap(entries.map((entry) => entry.tenantId)),
  ]);
  const actorMap = new Map(actors.map((entry) => [entry._id.toString(), entry]));

  return {
    items: entries.map((entry) =>
      toPlatformAuditLog(
        entry,
        actorMap.get(entry.actorId.toString()),
        tenants.get(normalizeObjectId(entry.tenantId) ?? ""),
      ),
    ),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}