/**
 * Shared realtime (Socket.IO) contracts.
 *
 * Pure TypeScript types only, so the Express server and the Next.js client
 * agree on event names and payloads. Payloads never carry secrets.
 */

import type { ActivityAction } from "./activity.js";
import type { CommentVisibility } from "./comment.js";
import type { TicketPriority, TicketStatus } from "./ticket.js";

export type RealtimeRole = "SUPER_ADMIN" | "ADMIN" | "AGENT" | "CUSTOMER";

export type TicketEventName =
  | "ticket:created"
  | "ticket:updated"
  | "ticket:assigned"
  | "ticket:status_changed"
  | "ticket:priority_changed";

/** Minimal ticket event context. Never a full MongoDB document. */
export interface TicketRealtimeEvent {
  ticketId: string;
  action: TicketEventName;
  changedFields?: string[];
  status?: TicketStatus;
  priority?: TicketPriority;
  assignedAgentId?: string | null;
  timestamp: string;
}

export interface CommentRealtimeEvent {
  ticketId: string;
  commentId: string;
  visibility: CommentVisibility;
  authorName?: string;
  body: string;
  timestamp: string;
}

export interface ActivityRealtimeEvent {
  ticketId: string;
  activityId: string;
  action: ActivityAction;
  description: string;
  timestamp: string;
}

export type NotificationType =
  | "TICKET_ASSIGNED"
  | "TICKET_STATUS_CHANGED"
  | "TICKET_PRIORITY_CHANGED"
  | "COMMENT_CREATED";

export interface NotificationPayload {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  ticketId?: string;
  timestamp: string;
}

/**
 * Administrative directory changes. Payloads carry only the resource kind and
 * action, never the changed record or its private fields.
 */
export type DirectoryResource =
  | "customer"
  | "agent"
  | "user"
  | "mailbox"
  | "routing"
  | "email";

export type DirectoryAction =
  | "created"
  | "updated"
  | "activated"
  | "deactivated"
  | "changed";

export interface DirectoryChangedPayload {
  resource: DirectoryResource;
  action: DirectoryAction;
  id?: string;
  timestamp: string;
}

export interface ConnectionReadyPayload {
  userId: string;
  role: RealtimeRole;
  tenantId?: string;
}

export interface ConnectionErrorPayload {
  message: string;
}

/** Server-to-client events. */
export interface ServerToClientEvents {
  "connection:ready": (payload: ConnectionReadyPayload) => void;
  "connection:error": (payload: ConnectionErrorPayload) => void;
  "ticket:created": (payload: TicketRealtimeEvent) => void;
  "ticket:updated": (payload: TicketRealtimeEvent) => void;
  "ticket:assigned": (payload: TicketRealtimeEvent) => void;
  "ticket:status_changed": (payload: TicketRealtimeEvent) => void;
  "ticket:priority_changed": (payload: TicketRealtimeEvent) => void;
  "comment:created": (payload: CommentRealtimeEvent) => void;
  "activity:created": (payload: ActivityRealtimeEvent) => void;
  "directory:changed": (payload: DirectoryChangedPayload) => void;
  "notification:new": (payload: NotificationPayload) => void;
}

export interface TicketSubscription {
  ticketId: string;
}

export interface SubscriptionResult {
  ok: boolean;
  error?: string;
}

/** Client-to-server events. Only validated ticket subscriptions are accepted. */
export interface ClientToServerEvents {
  "ticket:subscribe": (
    payload: TicketSubscription,
    ack?: (result: SubscriptionResult) => void,
  ) => void;
  "ticket:unsubscribe": (payload: TicketSubscription) => void;
}
