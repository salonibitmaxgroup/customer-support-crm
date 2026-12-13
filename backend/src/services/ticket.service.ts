import type { TenantUserContext } from "@crm/auth";
import type { PaginatedTicketsResponse, TicketResponse } from "@crm/contracts";
import {
  ACTIVITY_ACTION,
  ACTIVITY_ENTITY_TYPE,
  TICKET_CHANNEL,
  TICKET_STATUS,
  TicketModel,
  USER_ROLE,
  USER_STATUS,
  UserModel,
  findLatestPublicComments,
} from "@crm/database";
import { HttpError } from "../lib/http-error.js";
import { toTicketResponse, type SerializableTicket } from "../lib/serialize-ticket.js";
import type {
  AssignTicketBody,
  CreateTicketBody,
  TicketListQueryInput,
  UpdateTicketBody,
} from "../lib/ticket-validation.js";
import { recordActivity } from "./activity.service.js";
import { applyRoutingToNewTicket } from "./routing.service.js";
import {
  publishTicketAssigned,
  publishTicketEvent,
  publishTicketUnassigned,
} from "../realtime/publisher.js";
import {
  notifyTicketAssigned,
  notifyTicketCreated,
  notifyTicketPriorityChanged,
  notifyTicketStatusChanged,
} from "../email/notification.service.js";

/**
 * Mongoose casts string ids in queries, but its filter types expect ObjectId.
 * The cast is limited to query filters built only from validated input and
 * the authenticated context.
 */
type TicketFilter = Parameters<typeof TicketModel.findOne>[0];
type UserFilter = Parameters<typeof UserModel.findOne>[0];

const asTicketFilter = (filter: Record<string, unknown>): TicketFilter =>
  filter as unknown as TicketFilter;
const asUserFilter = (filter: Record<string, unknown>): UserFilter =>
  filter as unknown as UserFilter;

const notFound = (): HttpError => new HttpError(404, "NOT_FOUND", "Ticket not found");

type UserRef = { toString(): string } | null | undefined;

interface TicketUserSummary {
  id: string;
  name: string;
  email: string;
}

const refId = (value: UserRef): string | undefined =>
  value == null ? undefined : value.toString();

/**
 * Load the names of every customer and agent referenced by the tickets with
 * one query, so a ticket list never causes N+1 lookups.
 */
const loadTicketUsers = async (
  tickets: Array<{ customerId: UserRef; assignedAgentId?: UserRef }>,
): Promise<Map<string, TicketUserSummary>> => {
  const ids = new Set<string>();
  for (const ticket of tickets) {
    const customerId = refId(ticket.customerId);
    if (customerId) ids.add(customerId);
    const agentId = refId(ticket.assignedAgentId);
    if (agentId) ids.add(agentId);
  }
  if (ids.size === 0) return new Map();

  const users = await UserModel.find(asUserFilter({ _id: { $in: [...ids] } })).select(
    "name email",
  );
  return new Map(
    users.map((user) => [
      user._id.toString(),
      { id: user._id.toString(), name: user.name, email: user.email },
    ]),
  );
};

const withUserMap = (
  ticket: SerializableTicket,
  users: Map<string, TicketUserSummary>,
  lastMessage?: { body: string; createdAt: string },
) =>
  toTicketResponse(
    ticket,
    {
      customer: users.get(refId(ticket.customerId) ?? ""),
      assignedAgent: users.get(refId(ticket.assignedAgentId) ?? ""),
    },
    lastMessage,
  );

/** Serialize one ticket together with the names of its customer and agent. */
const toTicketWithUsers = async (ticket: SerializableTicket) =>
  withUserMap(ticket, await loadTicketUsers([ticket]));
const forbidden = (message: string): HttpError => new HttpError(403, "FORBIDDEN", message);

/** Fields each role may change through PATCH. */
const ROLE_UPDATABLE_FIELDS: Record<TenantUserContext["role"], readonly string[]> = {
  ADMIN: ["subject", "description", "priority", "status"],
  // The agent panel can change the workflow status only.
  AGENT: ["status"],
  CUSTOMER: ["subject", "description"],
};

/** Escape user text before it is used inside a regular expression. */
const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Ownership or assignment check for one ticket inside the tenant. */
export function canAccessTicket(
  actor: TenantUserContext,
  ticket: {
    customerId: { toString(): string };
    assignedAgentId?: { toString(): string } | null;
  },
): boolean {
  if (actor.role === "ADMIN") return true;
  if (actor.role === "AGENT") {
    return (
      ticket.assignedAgentId != null &&
      ticket.assignedAgentId.toString() === actor.userId
    );
  }
  return ticket.customerId.toString() === actor.userId;
}

/** Load one ticket scoped to the actor's tenant, or fail with a generic 404. */
const findAccessibleTicket = async (actor: TenantUserContext, ticketId: string) => {
  const ticket = await TicketModel.findOne(
    asTicketFilter({ _id: ticketId, tenantId: actor.tenantId }),
  );
  if (!ticket || !canAccessTicket(actor, ticket)) {
    // Same response for missing, other-tenant and unauthorized tickets.
    throw notFound();
  }
  return ticket;
};

export async function createTicket(
  actor: TenantUserContext,
  input: CreateTicketBody,
): Promise<TicketResponse> {
  const { customerId, ...ticketFields } = input;

  let ticketCustomerId: string;
  if (actor.role === USER_ROLE.CUSTOMER) {
    // Customers always create for themselves.
    if (customerId !== undefined) {
      throw forbidden("Customers cannot create tickets for another customer");
    }
    ticketCustomerId = actor.userId;
  } else if (actor.role === USER_ROLE.ADMIN) {
    // Admins create on behalf of a customer of their own tenant.
    if (customerId === undefined) {
      throw new HttpError(400, "CUSTOMER_REQUIRED", "A customer is required");
    }
    const customer = await UserModel.findOne(
      asUserFilter({
        _id: customerId,
        tenantId: actor.tenantId,
        role: USER_ROLE.CUSTOMER,
      }),
    );
    if (!customer) {
      // Never reveal whether the user exists in another tenant.
      throw new HttpError(400, "INVALID_CUSTOMER", "Customer is invalid or unavailable");
    }
    ticketCustomerId = customer._id.toString();
  } else {
    throw forbidden("Only customers and admins can create tickets");
  }

  // Customers never choose a channel: the browser value is ignored.
  const fields =
    actor.role === USER_ROLE.CUSTOMER
      ? { ...ticketFields, channel: TICKET_CHANNEL.WEB }
      : ticketFields;

  let ticket = await TicketModel.create({
    ...fields,
    tenantId: actor.tenantId,
    customerId: ticketCustomerId,
  });

  // Routing only applies to newly received tickets. An explicit reassignment
  // is a separate admin action and never goes through this path.
  const routing = await applyRoutingToNewTicket(actor.tenantId, ticket);
  if (routing) {
    const routed = await TicketModel.findByIdAndUpdate(
      ticket._id,
      { $set: { assignedAgentId: routing.agentId, assignedAt: new Date() } },
      { new: true },
    );
    if (routed) ticket = routed;
  }

  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.TICKET,
    entityId: ticket._id,
    ticketId: ticket._id,
    action: ACTIVITY_ACTION.TICKET_CREATED,
    description: "Ticket created",
  });

  publishTicketEvent(ticket, "ticket:created", { changedFields: ["created"] });

  if (routing) {
    await recordActivity({
      actor,
      entityType: ACTIVITY_ENTITY_TYPE.TICKET,
      entityId: ticket._id,
      ticketId: ticket._id,
      action: ACTIVITY_ACTION.TICKET_ASSIGNED,
      description: `Auto-assigned to ${routing.agentName} by ticket routing`,
    });
    publishTicketAssigned(ticket, routing.agentId);
    notifyTicketAssigned(ticket);
  }

  // Fire-and-forget: email problems never fail the ticket operation.
  notifyTicketCreated(ticket);

  return toTicketWithUsers(ticket);
}

/**
 * Remove an agent from a ticket. Admins only, tenant scoped, audited and
 * published through the existing realtime channels.
 */
export async function unassignTicket(
  actor: TenantUserContext,
  ticketId: string,
): Promise<TicketResponse> {
  if (actor.role !== "ADMIN") {
    throw forbidden("Only an admin can unassign tickets");
  }

  // The pre-update document gives us the previous agent without a second query.
  const ticket = await TicketModel.findOneAndUpdate(
    asTicketFilter({ _id: ticketId, tenantId: actor.tenantId }),
    { $unset: { assignedAgentId: 1, assignedAt: 1 } },
    { new: false },
  );
  if (!ticket) throw notFound();
  const previousAgentId = ticket.assignedAgentId?.toString() ?? null;
  ticket.assignedAgentId = undefined;
  ticket.assignedAt = undefined;

  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.TICKET,
    entityId: ticket._id,
    ticketId: ticket._id,
    action: ACTIVITY_ACTION.TICKET_ASSIGNED,
    description: "Ticket unassigned",
  });

  publishTicketUnassigned(ticket, previousAgentId);

  return toTicketWithUsers(ticket);
}

export async function listTickets(
  actor: TenantUserContext,
  query: TicketListQueryInput,
): Promise<PaginatedTicketsResponse> {
  // Every query starts with the authenticated tenant.
  const filter: Record<string, unknown> = { tenantId: actor.tenantId };

  // Role scope is applied before any client-supplied filter.
  if (actor.role === "AGENT") filter.assignedAgentId = actor.userId;
  if (actor.role === "CUSTOMER") filter.customerId = actor.userId;

  if (query.status) filter.status = query.status;
  if (query.priority) filter.priority = query.priority;
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ subject: pattern }, { description: pattern }];
  }

  const { page, limit } = query;
  const [tickets, total] = await Promise.all([
    TicketModel.find(asTicketFilter(filter))
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    TicketModel.countDocuments(asTicketFilter(filter)),
  ]);

  const users = await loadTicketUsers(tickets);

  // The agent inbox shows a conversation preview. One aggregation fills the
  // last public message for every ticket on the page.
  const latestComments =
    actor.role === "AGENT"
      ? await findLatestPublicComments(
          actor.tenantId,
          tickets.map((ticket) => ticket._id.toString()),
        )
      : new Map();

  return {
    items: tickets.map((ticket) => {
      const latest = latestComments.get(ticket._id.toString());
      return withUserMap(
        ticket,
        users,
        latest === undefined
          ? undefined
          : { body: latest.body, createdAt: latest.createdAt.toISOString() },
      );
    }),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

export async function getTicket(
  actor: TenantUserContext,
  ticketId: string,
): Promise<TicketResponse> {
  const ticket = await findAccessibleTicket(actor, ticketId);
  return toTicketWithUsers(ticket);
}

export async function updateTicket(
  actor: TenantUserContext,
  ticketId: string,
  input: UpdateTicketBody,
): Promise<TicketResponse> {
  const ticket = await findAccessibleTicket(actor, ticketId);

  const allowed = ROLE_UPDATABLE_FIELDS[actor.role];
  for (const field of Object.keys(input)) {
    if (!allowed.includes(field)) {
      throw forbidden(`You cannot update ${field}`);
    }
  }

  const update: Record<string, unknown> = { ...input };
  const unset: Record<string, 1> = {};

  if (input.status !== undefined) {
    if (input.status === TICKET_STATUS.RESOLVED) {
      // Record the first time this ticket becomes resolved.
      if (ticket.status !== TICKET_STATUS.RESOLVED) update.resolvedAt = new Date();
    } else {
      // Reopening or closing clears the resolution time.
      unset.resolvedAt = 1;
    }
  }

  const updateOperation: Record<string, unknown> = { $set: update };
  if (Object.keys(unset).length > 0) updateOperation.$unset = unset;

  const updated = await TicketModel.findOneAndUpdate(
    asTicketFilter({ _id: ticketId, tenantId: actor.tenantId }),
    updateOperation,
    { new: true, runValidators: true },
  );
  if (!updated) throw notFound();

  // Only real changes are audited. Audit writes happen after the update and
  // are awaited, so an audit failure surfaces as an error, not a false success.
  const auditEntries: Array<Promise<void>> = [];
  const audit = (
    action: (typeof ACTIVITY_ACTION)[keyof typeof ACTIVITY_ACTION],
    description: string,
    changes?: Array<{ field: string; from?: string | null; to?: string | null }>,
  ) => {
    auditEntries.push(
      recordActivity({
        actor,
        entityType: ACTIVITY_ENTITY_TYPE.TICKET,
        entityId: updated._id,
        ticketId: updated._id,
        action,
        description,
        changes,
      }),
    );
  };

  if (input.status !== undefined && input.status !== ticket.status) {
    audit(
      input.status === TICKET_STATUS.RESOLVED
        ? ACTIVITY_ACTION.TICKET_RESOLVED
        : input.status === TICKET_STATUS.CLOSED
          ? ACTIVITY_ACTION.TICKET_CLOSED
          : ACTIVITY_ACTION.TICKET_STATUS_CHANGED,
      `Status changed from ${ticket.status} to ${input.status}`,
      [{ field: "status", from: ticket.status, to: input.status }],
    );
  }
  if (input.priority !== undefined && input.priority !== ticket.priority) {
    audit(
      ACTIVITY_ACTION.TICKET_PRIORITY_CHANGED,
      `Priority changed from ${ticket.priority} to ${input.priority}`,
      [{ field: "priority", from: ticket.priority, to: input.priority }],
    );
  }
  // Long free text is not copied into the audit log, only the changed fields.
  const detailChanges = (["subject", "description"] as const)
    .filter((field) => input[field] !== undefined && input[field] !== ticket[field])
    .map((field) => ({ field }));
  if (detailChanges.length > 0) {
    audit(ACTIVITY_ACTION.TICKET_UPDATED, "Ticket details updated", detailChanges);
  }
  await Promise.all(auditEntries);

  // Realtime events mirror exactly the changes that were just persisted.
  if (input.status !== undefined && input.status !== ticket.status) {
    publishTicketEvent(updated, "ticket:status_changed", {
      changedFields: ["status"],
      status: input.status,
      actorId: actor.userId,
    });
    notifyTicketStatusChanged(updated, ticket.status);
  }
  if (input.priority !== undefined && input.priority !== ticket.priority) {
    publishTicketEvent(updated, "ticket:priority_changed", {
      changedFields: ["priority"],
      priority: input.priority,
      actorId: actor.userId,
    });
    notifyTicketPriorityChanged(updated, ticket.priority);
  }
  if (detailChanges.length > 0) {
    publishTicketEvent(updated, "ticket:updated", {
      changedFields: detailChanges.map((change) => change.field),
      actorId: actor.userId,
    });
  }

  return toTicketWithUsers(updated);
}

export async function assignTicket(
  actor: TenantUserContext,
  ticketId: string,
  input: AssignTicketBody,
): Promise<TicketResponse> {
  if (actor.role !== "ADMIN") {
    throw forbidden("Only an admin can assign tickets");
  }

  // The agent must exist in this tenant, hold the AGENT role and be active.
  const agent = await UserModel.findOne(
    asUserFilter({
      _id: input.assignedAgentId,
      tenantId: actor.tenantId,
      role: USER_ROLE.AGENT,
      status: USER_STATUS.ACTIVE,
    }),
  );
  if (!agent) {
    // Never reveal whether the user exists in another tenant.
    throw new HttpError(400, "INVALID_AGENT", "Agent is invalid or unavailable");
  }

  // The pre-update document gives us the previous agent without a second query.
  const ticket = await TicketModel.findOneAndUpdate(
    asTicketFilter({ _id: ticketId, tenantId: actor.tenantId }),
    { $set: { assignedAgentId: agent._id, assignedAt: new Date() } },
    { new: false, runValidators: true },
  );
  if (!ticket) throw notFound();
  const previousAgentId = ticket.assignedAgentId?.toString() ?? null;
  ticket.assignedAgentId = agent._id;
  ticket.assignedAt = new Date();

  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.TICKET,
    entityId: ticket._id,
    ticketId: ticket._id,
    action: ACTIVITY_ACTION.TICKET_ASSIGNED,
    description: `Assigned ticket to ${agent.name}`,
  });

  publishTicketAssigned(ticket, agent._id.toString(), previousAgentId);
  notifyTicketAssigned(ticket);

  return toTicketWithUsers(ticket);
}





