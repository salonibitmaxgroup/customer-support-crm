/**
 * Shared Activity (audit history) contracts.
 *
 * Pure TypeScript types and interfaces only. Keep this module independent of
 * databases, web frameworks and runtimes so every app can consume it.
 */

export type ActivityEntityType = "TICKET" | "CUSTOMER" | "AGENT" | "TEAM" | "SETTINGS";

export type ActivityAction =
  | "TICKET_CREATED"
  | "TICKET_ASSIGNED"
  | "TICKET_STATUS_CHANGED"
  | "TICKET_PRIORITY_CHANGED"
  | "TICKET_UPDATED"
  | "TICKET_RESOLVED"
  | "TICKET_CLOSED"
  | "CUSTOMER_CREATED"
  | "CUSTOMER_UPDATED"
  | "CUSTOMER_DEACTIVATED"
  | "AGENT_CREATED"
  | "AGENT_UPDATED"
  | "AGENT_DEACTIVATED"
  | "USER_CREATED"
  | "USER_UPDATED"
  | "USER_DEACTIVATED"
  | "USER_ACTIVATED"
  | "USER_PASSWORD_RESET"
  | "TEAM_CREATED"
  | "TEAM_UPDATED"
  | "TEAM_DEACTIVATED"
  | "TEAM_MEMBER_ADDED"
  | "TEAM_MEMBER_REMOVED"
  | "ROUTING_UPDATED"
  | "MAILBOX_UPDATED";

/** One previous/new value pair. Never contains secrets. */
export interface ActivityChange {
  field: string;
  from?: string | null;
  to?: string | null;
}

export type ActivityActorRole = "SUPER_ADMIN" | "ADMIN" | "AGENT" | "CUSTOMER";

/** Safe actor fields attached to an activity. Never includes private data. */
export interface ActivityActorSummary {
  id: string;
  name: string;
  role: ActivityActorRole;
}

export interface ActivityResponse {
  id: string;
  entityType: ActivityEntityType;
  entityId: string;
  ticketId?: string;
  action: ActivityAction;
  description: string;
  changes?: ActivityChange[];
  actor?: ActivityActorSummary;
  createdAt: string;
}

export interface ActivityListQuery {
  entityType?: ActivityEntityType;
  action?: ActivityAction;
  actorId?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedActivitiesResponse {
  items: ActivityResponse[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

