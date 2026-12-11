import type { TenantUserContext } from "@crm/auth";
import type {
  ActivityActorSummary,
  ActivityChange,
  PaginatedActivitiesResponse,
} from "@crm/contracts";
import {
  ACTIVITY_ACTION,
  ACTIVITY_ENTITY_TYPE,
  ActivityModel,
  TicketModel,
  USER_ROLE,
  UserModel,
  type ActivityAction,
  type ActivityEntityType,
} from "@crm/database";
import { HttpError } from "../lib/http-error.js";
import { toActivityResponse } from "../lib/serialize-activity.js";
import { canAccessTicket } from "./ticket.service.js";
import { publishActivity } from "../realtime/publisher.js";
import type { ActivityListQueryInput, TicketActivityListQueryInput } from "../lib/activity-validation.js";

/**
 * Mongoose casts string ids in queries, but its filter types expect ObjectId.
 * The cast is limited to query filters built only from validated input and
 * the authenticated context.
 */
type TicketFilter = Parameters<typeof TicketModel.findOne>[0];
type ActivityFilter = Parameters<typeof ActivityModel.find>[0];
type UserFilter = Parameters<typeof UserModel.findOne>[0];

const asTicketFilter = (filter: Record<string, unknown>): TicketFilter =>
  filter as unknown as TicketFilter;
const asActivityFilter = (filter: Record<string, unknown>): ActivityFilter =>
  filter as unknown as ActivityFilter;
const asUserFilter = (filter: Record<string, unknown>): UserFilter =>
  filter as unknown as UserFilter;

const ticketNotFound = (): HttpError => new HttpError(404, "NOT_FOUND", "Ticket not found");
const forbidden = (message: string): HttpError => new HttpError(403, "FORBIDDEN", message);

/**
 * Activities a customer may see. Assignment and other administrative details
 * stay internal to the support team.
 */
const CUSTOMER_VISIBLE_TICKET_ACTIONS: readonly ActivityAction[] = [
  ACTIVITY_ACTION.TICKET_CREATED,
  ACTIVITY_ACTION.TICKET_STATUS_CHANGED,
  ACTIVITY_ACTION.TICKET_PRIORITY_CHANGED,
  ACTIVITY_ACTION.TICKET_UPDATED,
  ACTIVITY_ACTION.TICKET_RESOLVED,
  ACTIVITY_ACTION.TICKET_CLOSED,
];

export interface RecordActivityInput {
  actor: TenantUserContext;
  entityType: ActivityEntityType;
  entityId: { toString(): string };
  action: ActivityAction;
  description: string;
  ticketId?: { toString(): string };
  changes?: ActivityChange[];
}

/**
 * Append one audit record.
 *
 * MongoDB runs standalone here, so there are no multi-document transactions.
 * Callers write the audit entry after the data change and await it: if the
 * audit write fails, the request fails loudly instead of reporting a success
 * that was never recorded.
 */
export async function recordActivity(input: RecordActivityInput): Promise<void> {
  const activity = await ActivityModel.create({
    // Actor and tenant always come from the verified context.
    tenantId: input.actor.tenantId,
    actorId: input.actor.userId,
    entityType: input.entityType,
    entityId: input.entityId.toString(),
    ticketId: input.ticketId?.toString(),
    action: input.action,
    description: input.description,
    changes: input.changes,
  });

  // Realtime delivery happens only after the audit record exists.
  publishActivity(activity);
}

/** Reuse the ticket access rules; cross-tenant ids look like missing tickets. */
async function requireAccessibleTicket(actor: TenantUserContext, ticketId: string) {
  const ticket = await TicketModel.findOne(
    asTicketFilter({ _id: ticketId, tenantId: actor.tenantId }),
  );
  if (!ticket || !canAccessTicket(actor, ticket)) throw ticketNotFound();
  return ticket;
}

/** Resolve safe actor fields for a page of activities with one query. */
async function loadActivityActors(
  activities: Array<{ actorId: { toString(): string } }>,
): Promise<Map<string, ActivityActorSummary>> {
  const ids = [...new Set(activities.map((activity) => activity.actorId.toString()))];
  if (ids.length === 0) return new Map();

  const users = await UserModel.find(asUserFilter({ _id: { $in: ids } })).select("name role");
  return new Map(
    users.map((user) => [
      user._id.toString(),
      { id: user._id.toString(), name: user.name, role: user.role },
    ]),
  );
}

async function paginateActivities(
  filter: Record<string, unknown>,
  query: { page: number; limit: number },
): Promise<PaginatedActivitiesResponse> {
  const { page, limit } = query;
  const [activities, total] = await Promise.all([
    ActivityModel.find(asActivityFilter(filter))
      // Newest first: the latest event is the most important.
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    ActivityModel.countDocuments(asActivityFilter(filter)),
  ]);

  const actors = await loadActivityActors(activities);

  return {
    items: activities.map((activity) =>
      toActivityResponse(activity, actors.get(activity.actorId.toString())),
    ),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

export async function listTicketActivities(
  actor: TenantUserContext,
  ticketId: string,
  query: TicketActivityListQueryInput,
): Promise<PaginatedActivitiesResponse> {
  await requireAccessibleTicket(actor, ticketId);

  const filter: Record<string, unknown> = { tenantId: actor.tenantId, ticketId };
  if (actor.role === USER_ROLE.CUSTOMER) {
    filter.action = { $in: CUSTOMER_VISIBLE_TICKET_ACTIONS };
  }

  return paginateActivities(filter, query);
}

/** Admin-only feed across tickets, customers and agents. */
export async function listActivities(
  actor: TenantUserContext,
  query: ActivityListQueryInput,
): Promise<PaginatedActivitiesResponse> {
  if (actor.role !== USER_ROLE.ADMIN) {
    throw forbidden("Only an admin can view all activity");
  }

  const filter: Record<string, unknown> = { tenantId: actor.tenantId };
  if (query.entityType) filter.entityType = query.entityType;
  if (query.action) filter.action = query.action;
  if (query.actorId) filter.actorId = query.actorId;

  return paginateActivities(filter, query);
}

