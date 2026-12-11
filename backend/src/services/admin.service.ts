import { hashPassword, type TenantUserContext } from "@crm/auth";
import type {
  AdminOverviewResponse,
  AdminReportResponse,
  AdminUserResponse,
  AgentWorkloadItem,
  DistributionItem,
  PaginatedAdminUsersResponse,
  RolePermissionOverviewResponse,
  RoutingSettingsResponse,
  TimeSeriesPoint,
} from "@crm/contracts";
import {
  ACTIVITY_ACTION,
  ACTIVITY_ENTITY_TYPE,
  ActivityModel,
  RoutingSettingsModel,
  TICKET_PRIORITY,
  TICKET_STATUS,
  TicketModel,
  USER_ROLE,
  USER_STATUS,
  UserModel,
  toObjectId,
} from "@crm/database";
import { HttpError } from "../lib/http-error.js";
import { toAdminUserResponse } from "../lib/serialize-admin.js";
import { toRoutingResponse } from "../lib/serialize-admin.js";
import type {
  AdminTicketListQueryInput,
  AdminUserListQueryInput,
  CreateAdminUserBody,
  ReportQueryInput,
  UpdateAdminUserBody,
  UpdateRoutingBody,
} from "../lib/admin-validation.js";
import { recordActivity } from "./activity.service.js";
import { assertRoutingTargets } from "./routing.service.js";
import { disconnectUser, publishDirectoryChanged } from "../realtime/publisher.js";

type UserFilter = Parameters<typeof UserModel.findOne>[0];
type ActivityFilter = Parameters<typeof ActivityModel.find>[0];
type RoutingFilter = Parameters<typeof RoutingSettingsModel.findOne>[0];

const asUserFilter = (filter: Record<string, unknown>): UserFilter =>
  filter as unknown as UserFilter;
const asActivityFilter = (filter: Record<string, unknown>): ActivityFilter =>
  filter as unknown as ActivityFilter;
const asRoutingFilter = (filter: Record<string, unknown>): RoutingFilter =>
  filter as unknown as RoutingFilter;

const forbidden = (message: string): HttpError => new HttpError(403, "FORBIDDEN", message);
const userNotFound = (): HttpError => new HttpError(404, "NOT_FOUND", "User not found");

const DAY_MS = 86_400_000;

const ACTIVE_TICKET_STATUSES = [
  TICKET_STATUS.OPEN,
  TICKET_STATUS.IN_PROGRESS,
  TICKET_STATUS.WAITING_FOR_CUSTOMER,
];

const STATUS_LABELS: Record<string, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  WAITING_FOR_CUSTOMER: "Waiting for customer",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};
const PRIORITY_LABELS: Record<string, string> = {
  LOW: "Low",
  NORMAL: "Normal",
  HIGH: "High",
  URGENT: "Urgent",
};
const CHANNEL_LABELS: Record<string, string> = {
  WEB: "Web",
  EMAIL: "Email",
  CHAT: "Chat",
};

const requireAdmin = (actor: TenantUserContext): void => {
  if (actor.role !== USER_ROLE.ADMIN) {
    throw forbidden("Only an admin can use the admin dashboard");
  }
};

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function parseDate(value: string, endOfDay: boolean): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new HttpError(400, "INVALID_DATE", "Date is invalid");
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    date.setUTCHours(endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0);
  }
  return date;
}

function resolveRange(from?: string, to?: string): { from: Date; to: Date } {
  const end = to ? parseDate(to, true) : new Date();
  const start = from ? parseDate(from, false) : new Date(end.getTime() - 29 * DAY_MS);
  if (start.getTime() > end.getTime()) {
    throw new HttpError(400, "INVALID_RANGE", "The start date must be before the end date");
  }
  return { from: start, to: end };
}

const dateFormat = (groupBy: "day" | "week" | "month"): string =>
  groupBy === "month" ? "%Y-%m" : groupBy === "week" ? "%G-W%V" : "%Y-%m-%d";

function fillDays(
  rows: Array<{ _id: string; count: number }>,
  from: Date,
  to: Date,
): TimeSeriesPoint[] {
  const known = new Map(rows.map((row) => [row._id, row.count]));
  const points: TimeSeriesPoint[] = [];
  const cursor = new Date(
    Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()),
  );
  const limit = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()));
  while (cursor.getTime() <= limit.getTime() && points.length < 400) {
    const key = cursor.toISOString().slice(0, 10);
    points.push({ date: key, count: known.get(key) ?? 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return points;
}

async function volumeSeries(
  tenantId: string,
  from: Date,
  to: Date,
  groupBy: "day" | "week" | "month",
): Promise<TimeSeriesPoint[]> {
  const rows = await TicketModel.aggregate<{ _id: string; count: number }>([
    { $match: { tenantId: toObjectId(tenantId), createdAt: { $gte: from, $lte: to } } },
    {
      $group: {
        _id: {
          $dateToString: {
            format: dateFormat(groupBy),
            date: "$createdAt",
            timezone: "UTC",
          },
        },
        count: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ]);
  return groupBy === "day"
    ? fillDays(rows, from, to)
    : rows.map((row) => ({ date: row._id, count: row.count }));
}

async function distribution(
  tenantId: string,
  field: "status" | "priority" | "channel",
  labels: Record<string, string>,
): Promise<DistributionItem[]> {
  const rows = await TicketModel.aggregate<{ _id: string; count: number }>([
    { $match: { tenantId: toObjectId(tenantId) } },
    { $group: { _id: `$${field}`, count: { $sum: 1 } } },
    { $sort: { count: -1 } },
  ]);
  return rows.map((row) => ({
    key: row._id,
    label: labels[row._id] ?? row._id,
    count: row.count,
  }));
}

async function agentWorkload(tenantId: string): Promise<AgentWorkloadItem[]> {
  const rows = await TicketModel.aggregate<{
    _id: { toString(): string };
    openTickets: number;
    inProgressTickets: number;
    totalTickets: number;
  }>([
    {
      $match: {
        tenantId: toObjectId(tenantId),
        assignedAgentId: { $ne: null },
        status: { $in: ACTIVE_TICKET_STATUSES },
      },
    },
    {
      $group: {
        _id: "$assignedAgentId",
        openTickets: { $sum: { $cond: [{ $eq: ["$status", "OPEN"] }, 1, 0] } },
        inProgressTickets: {
          $sum: { $cond: [{ $eq: ["$status", "IN_PROGRESS"] }, 1, 0] },
        },
        totalTickets: { $sum: 1 },
      },
    },
    { $sort: { totalTickets: -1 } },
    { $limit: 10 },
  ]);
  if (rows.length === 0) return [];

  const users = await UserModel.find(
    asUserFilter({ _id: { $in: rows.map((row) => row._id) }, tenantId }),
  ).select("name");
  const names = new Map(users.map((user) => [user._id.toString(), user.name]));

  return rows.map((row) => ({
    agentId: row._id.toString(),
    name: names.get(row._id.toString()) ?? "Unknown agent",
    openTickets: row.openTickets,
    inProgressTickets: row.inProgressTickets,
    totalTickets: row.totalTickets,
  }));
}

export async function listAdminUsers(
  actor: TenantUserContext,
  query: AdminUserListQueryInput,
): Promise<PaginatedAdminUsersResponse> {
  requireAdmin(actor);
  const filter: Record<string, unknown> = {
    tenantId: actor.tenantId,
    role: { $ne: USER_ROLE.SUPER_ADMIN },
  };
  if (query.role) filter.role = query.role;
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

  return {
    items: users.map((user) =>
      toAdminUserResponse(user as unknown as Parameters<typeof toAdminUserResponse>[0]),
    ),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

async function findTenantUser(actor: TenantUserContext, userId: string) {
  const user = await UserModel.findOne(
    asUserFilter({
      _id: userId,
      tenantId: actor.tenantId,
      role: { $ne: USER_ROLE.SUPER_ADMIN },
    }),
  );
  if (!user) throw userNotFound();
  return user;
}

export async function getAdminUser(
  actor: TenantUserContext,
  userId: string,
): Promise<AdminUserResponse> {
  requireAdmin(actor);
  const user = await findTenantUser(actor, userId);
  return toAdminUserResponse(user as unknown as Parameters<typeof toAdminUserResponse>[0]);
}

export async function createAdminUser(
  actor: TenantUserContext,
  input: CreateAdminUserBody,
): Promise<AdminUserResponse> {
  requireAdmin(actor);
  // Validation only allows ADMIN, AGENT or CUSTOMER. SUPER_ADMIN is impossible.
  const existing = await UserModel.findOne(
    asUserFilter({ tenantId: actor.tenantId, email: input.email }),
  );
  if (existing) {
    throw new HttpError(409, "EMAIL_IN_USE", "This email is already used in your company");
  }

  const user = await UserModel.create({
    tenantId: actor.tenantId,
    name: input.name,
    email: input.email,
    passwordHash: await hashPassword(input.password),
    role: input.role,
    status: USER_STATUS.ACTIVE,
  });

  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.AGENT,
    entityId: user._id,
    action: ACTIVITY_ACTION.USER_CREATED,
    description: `${input.role} account created for ${user.email}`,
  });
  publishDirectoryChanged(actor.tenantId, "user", "created", user._id.toString());

  return toAdminUserResponse(user as unknown as Parameters<typeof toAdminUserResponse>[0]);
}

export async function updateAdminUser(
  actor: TenantUserContext,
  userId: string,
  input: UpdateAdminUserBody,
): Promise<AdminUserResponse> {
  requireAdmin(actor);
  const user = await findTenantUser(actor, userId);
  const isSelf = user._id.toString() === actor.userId;
  const previousRole = user.role;

  if (isSelf && input.role !== undefined && input.role !== USER_ROLE.ADMIN) {
    throw new HttpError(400, "SELF_ROLE", "You cannot remove your own admin role");
  }
  if (isSelf && input.status === USER_STATUS.SUSPENDED) {
    throw new HttpError(400, "SELF_SUSPEND", "You cannot suspend your own account");
  }

  const losesAdmin =
    user.role === USER_ROLE.ADMIN &&
    ((input.role !== undefined && input.role !== USER_ROLE.ADMIN) ||
      input.status === USER_STATUS.SUSPENDED);
  if (losesAdmin) {
    const otherAdmins = await UserModel.countDocuments(
      asUserFilter({
        tenantId: actor.tenantId,
        role: USER_ROLE.ADMIN,
        status: USER_STATUS.ACTIVE,
        _id: { $ne: user._id },
      }),
    );
    if (otherAdmins === 0) {
      throw new HttpError(
        409,
        "LAST_ADMIN",
        "At least one active administrator must remain in the company",
      );
    }
  }

  if (input.email !== undefined && input.email !== user.email) {
    const duplicate = await UserModel.findOne(
      asUserFilter({ tenantId: actor.tenantId, email: input.email, _id: { $ne: user._id } }),
    );
    if (duplicate) {
      throw new HttpError(409, "EMAIL_IN_USE", "This email is already used in your company");
    }
  }

  const previousStatus = user.status;
  if (input.name !== undefined) user.name = input.name;
  if (input.email !== undefined) user.email = input.email;
  if (input.role !== undefined) user.role = input.role;
  if (input.status !== undefined) user.status = input.status;
  await user.save();

  const statusChanged = input.status !== undefined && input.status !== previousStatus;
  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.AGENT,
    entityId: user._id,
    action:
      statusChanged && input.status === USER_STATUS.SUSPENDED
        ? ACTIVITY_ACTION.USER_DEACTIVATED
        : statusChanged
          ? ACTIVITY_ACTION.USER_ACTIVATED
          : ACTIVITY_ACTION.USER_UPDATED,
    description: `User ${user.email} updated`,
  });

  const roleChanged = input.role !== undefined && input.role !== previousRole;
  if (input.status === USER_STATUS.SUSPENDED || roleChanged) {
    // Revoke existing sockets when the account or its access level changes.
    disconnectUser(user._id.toString());
  }
  publishDirectoryChanged(
    actor.tenantId,
    "user",
    statusChanged && input.status === USER_STATUS.SUSPENDED
      ? "deactivated"
      : statusChanged
        ? "activated"
        : "updated",
    user._id.toString(),
  );

  return toAdminUserResponse(user as unknown as Parameters<typeof toAdminUserResponse>[0]);
}

export async function resetUserPassword(
  actor: TenantUserContext,
  userId: string,
  password: string,
): Promise<AdminUserResponse> {
  requireAdmin(actor);
  const user = await findTenantUser(actor, userId);
  user.passwordHash = await hashPassword(password);
  await user.save();

  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.AGENT,
    entityId: user._id,
    action: ACTIVITY_ACTION.USER_PASSWORD_RESET,
    description: `Password reset for ${user.email}`,
  });
  disconnectUser(user._id.toString());

  return toAdminUserResponse(user as unknown as Parameters<typeof toAdminUserResponse>[0]);
}

export async function getRoleOverview(
  actor: TenantUserContext,
): Promise<RolePermissionOverviewResponse> {
  requireAdmin(actor);
  return {
    customRolesSupported: false,
    items: [
      {
        role: "ADMIN",
        label: "Administrator",
        description: "Runs the support operation for one company.",
        capabilities: [
          "Manage users, teams and mailboxes",
          "Configure ticket routing",
          "View every ticket in the company",
          "Assign and reassign tickets to agents",
          "View reports and audit history",
          "Update ticket details, priority and status",
        ],
      },
      {
        role: "AGENT",
        label: "Support agent",
        description: "Works the tickets assigned to them.",
        capabilities: [
          "View assigned tickets",
          "Reply to customers and add internal notes",
          "Change the workflow status of assigned tickets",
        ],
      },
      {
        role: "CUSTOMER",
        label: "Customer",
        description: "Requests support from the company.",
        capabilities: [
          "Create tickets for themselves",
          "View their own tickets and public replies",
          "Reply on their own tickets",
        ],
      },
    ],
  };
}

export async function getAdminOverview(
  actor: TenantUserContext,
  query: { from?: string; to?: string; groupBy: "day" | "week" | "month" },
): Promise<AdminOverviewResponse> {
  requireAdmin(actor);
  const range = resolveRange(query.from, query.to);
  const tenant = toObjectId(actor.tenantId);

  const [statusRows, priorityRows, totalAgents, activeAgents, recent, workload, trend] =
    await Promise.all([
      TicketModel.aggregate<{ _id: string; count: number }>([
        { $match: { tenantId: tenant } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      TicketModel.aggregate<{ _id: string; count: number }>([
        { $match: { tenantId: tenant } },
        { $group: { _id: "$priority", count: { $sum: 1 } } },
      ]),
      UserModel.countDocuments(
        asUserFilter({ tenantId: actor.tenantId, role: USER_ROLE.AGENT }),
      ),
      UserModel.countDocuments(
        asUserFilter({
          tenantId: actor.tenantId,
          role: USER_ROLE.AGENT,
          status: USER_STATUS.ACTIVE,
        }),
      ),
      ActivityModel.find(
        asActivityFilter({
          tenantId: actor.tenantId,
          createdAt: { $gte: range.from, $lte: range.to },
        }),
      )
        .sort({ createdAt: -1 })
        .limit(10),
      agentWorkload(actor.tenantId),
      volumeSeries(actor.tenantId, range.from, range.to, query.groupBy),
    ]);

  const statusCount = new Map(statusRows.map((row) => [row._id, row.count]));
  const recentActors = await UserModel.find(
    asUserFilter({ _id: { $in: recent.map((item) => item.actorId) }, tenantId: actor.tenantId }),
  ).select("name");
  const actorNames = new Map(recentActors.map((user) => [user._id.toString(), user.name]));

  return {
    counts: {
      totalTickets: statusRows.reduce((sum, row) => sum + row.count, 0),
      open: statusCount.get(TICKET_STATUS.OPEN) ?? 0,
      inProgress: statusCount.get(TICKET_STATUS.IN_PROGRESS) ?? 0,
      waitingForCustomer: statusCount.get(TICKET_STATUS.WAITING_FOR_CUSTOMER) ?? 0,
      resolved: statusCount.get(TICKET_STATUS.RESOLVED) ?? 0,
      closed: statusCount.get(TICKET_STATUS.CLOSED) ?? 0,
      totalAgents,
      activeAgents,
    },
    statusDistribution: statusRows
      .map((row) => ({
        key: row._id,
        label: STATUS_LABELS[row._id] ?? row._id,
        count: row.count,
      }))
      .sort((a, b) => b.count - a.count),
    priorityDistribution: priorityRows
      .map((row) => ({
        key: row._id,
        label: PRIORITY_LABELS[row._id] ?? row._id,
        count: row.count,
      }))
      .sort((a, b) => b.count - a.count),
    volumeTrend: trend,
    agentWorkload: workload,
    recentActivity: recent.map((item) => ({
      id: item._id.toString(),
      action: item.action,
      description: item.description,
      ...(actorNames.has(item.actorId.toString())
        ? { actorName: actorNames.get(item.actorId.toString()) }
        : {}),
      ...(item.ticketId == null ? {} : { ticketId: item.ticketId.toString() }),
      createdAt: item.createdAt.toISOString(),
    })),
    range: {
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      groupBy: query.groupBy,
    },
  };
}

export async function getAdminReports(
  actor: TenantUserContext,
  query: ReportQueryInput,
): Promise<AdminReportResponse> {
  requireAdmin(actor);
  const range = resolveRange(query.from, query.to);
  const tenant = toObjectId(actor.tenantId);
  const match = { tenantId: tenant, createdAt: { $gte: range.from, $lte: range.to } };

  const [statusRows, priorityRows, channelRows, assignedCount, unassignedCount, avgRows, trend] =
    await Promise.all([
      TicketModel.aggregate<{ _id: string; count: number }>([
        { $match: match },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      TicketModel.aggregate<{ _id: string; count: number }>([
        { $match: match },
        { $group: { _id: "$priority", count: { $sum: 1 } } },
      ]),
      TicketModel.aggregate<{ _id: string; count: number }>([
        { $match: match },
        { $group: { _id: "$channel", count: { $sum: 1 } } },
      ]),
      TicketModel.countDocuments({ ...match, assignedAgentId: { $ne: null } } as never),
      TicketModel.countDocuments({ ...match, assignedAgentId: null } as never),
      TicketModel.aggregate<{ average: number }>([
        { $match: { ...match, resolvedAt: { $ne: null } } },
        {
          $project: {
            hours: {
              $divide: [{ $subtract: ["$resolvedAt", "$createdAt"] }, 3_600_000],
            },
          },
        },
        { $group: { _id: null, average: { $avg: "$hours" } } },
      ]),
      volumeSeries(actor.tenantId, range.from, range.to, query.groupBy),
    ]);

  const statusCount = new Map(statusRows.map((row) => [row._id, row.count]));
  const openTickets = ACTIVE_TICKET_STATUSES.reduce(
    (sum, status) => sum + (statusCount.get(status) ?? 0),
    0,
  );
  const resolvedTickets =
    (statusCount.get(TICKET_STATUS.RESOLVED) ?? 0) +
    (statusCount.get(TICKET_STATUS.CLOSED) ?? 0);

  const average = avgRows[0]?.average;
  return {
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    totalTickets: statusRows.reduce((sum, row) => sum + row.count, 0),
    resolvedTickets,
    openTickets,
    closedTickets: resolvedTickets,
    averageResolutionHours:
      average === undefined || !Number.isFinite(average) ? null : Math.round(average * 10) / 10,
    volumeByDay: trend,
    byPriority: priorityRows.map((row) => ({
      key: row._id,
      label: PRIORITY_LABELS[row._id] ?? row._id,
      count: row.count,
    })),
    byChannel: channelRows.map((row) => ({
      key: row._id,
      label: CHANNEL_LABELS[row._id] ?? row._id,
      count: row.count,
    })),
    agentWorkload: await agentWorkload(actor.tenantId),
    assignedCount,
    unassignedCount,
  };
}

export async function saveRoutingSettings(
  actor: TenantUserContext,
  input: UpdateRoutingBody,
): Promise<RoutingSettingsResponse> {
  requireAdmin(actor);
  await assertRoutingTargets(actor, [
    {
      ...(input.defaultAgentId === undefined ? {} : { agentId: input.defaultAgentId }),
      ...(input.defaultTeamId === undefined ? {} : { teamId: input.defaultTeamId }),
    },
    ...input.priorityRules,
    ...input.channelRules,
  ]);

  const existing = await RoutingSettingsModel.findOne(
    asRoutingFilter({ tenantId: actor.tenantId }),
  );
  const payload = {
    defaultAssignment: input.defaultAssignment,
    defaultAgentId: input.defaultAgentId,
    defaultTeamId: input.defaultTeamId,
    priorityRules: input.priorityRules.map((rule) => ({
      priority: rule.priority,
      agentId: rule.agentId,
      teamId: rule.teamId,
    })),
    channelRules: input.channelRules.map((rule) => ({
      channel: rule.channel,
      agentId: rule.agentId,
      teamId: rule.teamId,
    })),
    unassignedHandling: input.unassignedHandling,
    updatedBy: actor.userId,
  };

  let saved;
  if (existing) {
    existing.set(payload);
    saved = await existing.save();
  } else {
    saved = await RoutingSettingsModel.create({ tenantId: actor.tenantId, ...payload });
  }

  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.SETTINGS,
    entityId: saved._id,
    action: ACTIVITY_ACTION.ROUTING_UPDATED,
    description: "Ticket routing settings updated",
  });
  publishDirectoryChanged(actor.tenantId, "routing", "changed", saved._id.toString());

  return toRoutingResponse(saved);
}

export async function listAdminTickets(
  actor: TenantUserContext,
  query: AdminTicketListQueryInput,
) {
  requireAdmin(actor);
  const filter: Record<string, unknown> = { tenantId: actor.tenantId };
  if (query.status) filter.status = query.status;
  if (query.priority) filter.priority = query.priority;
  if (query.channel) filter.channel = query.channel;
  if (query.assignedAgentId) filter.assignedAgentId = query.assignedAgentId;
  if (query.unassigned === "true") filter.assignedAgentId = null;
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    const or: Record<string, unknown>[] = [{ subject: pattern }, { description: pattern }];
    if (/^[a-f0-9]{24}$/i.test(query.search)) or.push({ _id: query.search });
    const users = await UserModel.find(
      asUserFilter({
        tenantId: actor.tenantId,
        $or: [{ name: pattern }, { email: pattern }],
      }),
    ).select("_id role");
    const customerIds = users.filter((u) => u.role === USER_ROLE.CUSTOMER).map((u) => u._id);
    const agentIds = users.filter((u) => u.role === USER_ROLE.AGENT).map((u) => u._id);
    if (customerIds.length > 0) or.push({ customerId: { $in: customerIds } });
    if (agentIds.length > 0) or.push({ assignedAgentId: { $in: agentIds } });
    filter.$or = or;
  }

  const { page, limit } = query;
  const sort = { [query.sortBy]: query.sortDir === "asc" ? 1 : -1 } as Record<string, 1 | -1>;
  const [tickets, total] = await Promise.all([
    TicketModel.find(filter as never)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit),
    TicketModel.countDocuments(filter as never),
  ]);

  const ids = new Set<string>();
  for (const ticket of tickets) {
    ids.add(ticket.customerId.toString());
    if (ticket.assignedAgentId) ids.add(ticket.assignedAgentId.toString());
  }
  const users = await UserModel.find(
    asUserFilter({ _id: { $in: [...ids] }, tenantId: actor.tenantId }),
  ).select("name email");
  const summaries = new Map(
    users.map((user) => [
      user._id.toString(),
      { id: user._id.toString(), name: user.name, email: user.email },
    ]),
  );

  return {
    items: tickets.map((ticket) => ({
      id: ticket._id.toString(),
      tenantId: ticket.tenantId.toString(),
      subject: ticket.subject,
      description: ticket.description,
      status: ticket.status,
      priority: ticket.priority,
      channel: ticket.channel,
      customerId: ticket.customerId.toString(),
      ...(ticket.assignedAgentId == null
        ? {}
        : { assignedAgentId: ticket.assignedAgentId.toString() }),
      ...(ticket.assignedAt == null ? {} : { assignedAt: ticket.assignedAt.toISOString() }),
      ...(ticket.resolvedAt == null ? {} : { resolvedAt: ticket.resolvedAt.toISOString() }),
      createdAt: ticket.createdAt.toISOString(),
      updatedAt: ticket.updatedAt.toISOString(),
      ...(summaries.has(ticket.customerId.toString())
        ? { customer: summaries.get(ticket.customerId.toString()) }
        : {}),
      ...(ticket.assignedAgentId != null &&
      summaries.has(ticket.assignedAgentId.toString())
        ? { assignedAgent: summaries.get(ticket.assignedAgentId.toString()) }
        : {}),
    })),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}
