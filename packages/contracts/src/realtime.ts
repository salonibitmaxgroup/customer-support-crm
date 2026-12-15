/**
 * Shared realtime (Socket.IO) contracts.
 *
 * Pure TypeScript types only, so the Express server and the Next.js client
 * agree on event names and payloads. Payloads never carry secrets.
 */

import type { ActivityAction } from "./activity.js";
import type { CommentVisibility } from "./comment.js";
import type {
  LiveChatAcceptInput,
  LiveChatAcceptResult,
  LiveChatAssignedPayload,
  LiveChatEndInput,
  LiveChatEndResult,
  LiveChatEndedPayload,
  LiveChatIncomingPayload,
  LiveChatMessageEvent,
  LiveChatMessageInput,
  LiveChatMessageResult,
  LiveChatOpenInput,
  LiveChatOpenResult,
  LiveChatPresencePayload,
  LiveChatReactionInput,
  LiveChatReactionPayload,
  LiveChatReactionResult,
  LiveChatReceiptInput,
  LiveChatReceiptPayload,
  LiveChatReceiptResult,
  LiveChatRequestInput,
  LiveChatRequestResult,
  LiveChatRequeuedPayload,
  LiveChatSearchInput,
  LiveChatSearchResult,
  LiveChatSyncResult,
  LiveChatTypingInput,
  LiveChatTypingPayload,
} from "./livechat.js";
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
  "livechat:incoming": (payload: LiveChatIncomingPayload) => void;
  "livechat:assigned": (payload: LiveChatAssignedPayload) => void;
  "livechat:message:new": (payload: LiveChatMessageEvent) => void;
  "livechat:ended": (payload: LiveChatEndedPayload) => void;
  "livechat:requeued": (payload: LiveChatRequeuedPayload) => void;
  "livechat:receipt": (payload: LiveChatReceiptPayload) => void;
  "livechat:typing:update": (payload: LiveChatTypingPayload) => void;
  "livechat:presence": (payload: LiveChatPresencePayload) => void;
  "livechat:reaction:update": (payload: LiveChatReactionPayload) => void;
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
  "livechat:request": (
    payload: LiveChatRequestInput,
    ack?: (result: LiveChatRequestResult) => void,
  ) => void;
  "livechat:accept": (
    payload: LiveChatAcceptInput,
    ack?: (result: LiveChatAcceptResult) => void,
  ) => void;
  "livechat:message": (
    payload: LiveChatMessageInput,
    ack?: (result: LiveChatMessageResult) => void,
  ) => void;
  "livechat:end": (
    payload: LiveChatEndInput,
    ack?: (result: LiveChatEndResult) => void,
  ) => void;
  "livechat:open": (
    payload: LiveChatOpenInput,
    ack?: (result: LiveChatOpenResult) => void,
  ) => void;
  "livechat:sync": (ack?: (result: LiveChatSyncResult) => void) => void;
  "livechat:delivered": (
    payload: LiveChatReceiptInput,
    ack?: (result: LiveChatReceiptResult) => void,
  ) => void;
  "livechat:read": (
    payload: LiveChatReceiptInput,
    ack?: (result: LiveChatReceiptResult) => void,
  ) => void;
  "livechat:typing": (payload: LiveChatTypingInput) => void;
  "livechat:reaction": (
    payload: LiveChatReactionInput,
    ack?: (result: LiveChatReactionResult) => void,
  ) => void;
  "livechat:search": (
    payload: LiveChatSearchInput,
    ack?: (result: LiveChatSearchResult) => void,
  ) => void;
}
