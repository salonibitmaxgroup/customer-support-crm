import { randomUUID } from "node:crypto";
import type {
  ActivityRealtimeEvent,
  CommentRealtimeEvent,
  DirectoryAction,
  DirectoryChangedPayload,
  DirectoryResource,
  NotificationPayload,
  NotificationType,
  TicketEventName,
  TicketRealtimeEvent,
} from "@crm/contracts";
import type {
  ActivityAction,
  CommentVisibility,
  TicketPriority,
  TicketStatus,
} from "@crm/database";
import { tenantStaffRoom, ticketCustomerRoom, ticketStaffRoom, userRoom } from "./room-names.js";
import { getRealtimeServer } from "./realtime-server.js";

/**
 * Realtime event publishing. Every function is a no-op when Socket.IO is not
 * attached (unit tests), and is only called after the database write succeeds.
 */

interface TicketLike {
  _id: { toString(): string };
  tenantId: { toString(): string };
  customerId: { toString(): string };
  assignedAgentId?: { toString(): string } | null;
}

interface TicketRef {
  id: string;
  tenantId: string;
  customerId: string;
  assignedAgentId: string | null;
}

const now = (): string => new Date().toISOString();

const emit = (room: string, event: string, payload: unknown): void => {
  const io = getRealtimeServer();
  if (!io) return;
  // Event names and payloads are fixed by this module, not by clients.
  const target = io.to(room) as unknown as {
    emit: (event: string, payload: unknown) => void;
  };
  target.emit(event, payload);
};

const notify = (
  room: string,
  type: NotificationType,
  title: string,
  message: string,
  ticketId?: string,
): void => {
  const payload: NotificationPayload = {
    id: randomUUID(),
    type,
    title,
    message,
    ...(ticketId === undefined ? {} : { ticketId }),
    timestamp: now(),
  };
  emit(room, "notification:new", payload);
};

const ticketRef = (ticket: TicketLike): TicketRef => ({
  id: ticket._id.toString(),
  tenantId: ticket.tenantId.toString(),
  customerId: ticket.customerId.toString(),
  assignedAgentId: ticket.assignedAgentId == null ? null : ticket.assignedAgentId.toString(),
});

export interface TicketEventContext {
  changedFields?: string[];
  status?: TicketStatus;
  priority?: TicketPriority;
  /** User who caused the change; they are not notified about their own action. */
  actorId?: string;
}

/** Ticket events a customer may see; assignment stays internal to staff. */
const CUSTOMER_VISIBLE_TICKET_EVENTS: readonly TicketEventName[] = [
  "ticket:created",
  "ticket:updated",
  "ticket:status_changed",
  "ticket:priority_changed",
];

/** Ticket lifecycle event for staff, the owning customer and tenant admins. */
export function publishTicketEvent(
  ticket: TicketLike,
  event: TicketEventName,
  context: TicketEventContext = {},
): void {
  if (!getRealtimeServer()) return;
  const ref = ticketRef(ticket);
  const payload: TicketRealtimeEvent = {
    ticketId: ref.id,
    action: event,
    ...(context.changedFields === undefined ? {} : { changedFields: context.changedFields }),
    ...(context.status === undefined ? {} : { status: context.status }),
    ...(context.priority === undefined ? {} : { priority: context.priority }),
    timestamp: now(),
  };

  emit(ticketStaffRoom(ref.id), event, payload);
  // Admins keep their ticket list fresh.
  emit(tenantStaffRoom(ref.tenantId), event, payload);

  // Personal rooms keep each user's list and dashboard fresh without widening
  // their access: customers only get their own tickets, agents only assigned.
  if (CUSTOMER_VISIBLE_TICKET_EVENTS.includes(event)) {
    emit(ticketCustomerRoom(ref.id), event, payload);
    emit(userRoom(ref.customerId), event, payload);
  }
  if (ref.assignedAgentId) emit(userRoom(ref.assignedAgentId), event, payload);

  if (event === "ticket:status_changed") {
    const message = `Ticket status changed to ${context.status ?? "a new value"}.`;
    if (context.actorId !== ref.customerId) {
      notify(userRoom(ref.customerId), "TICKET_STATUS_CHANGED", "Ticket status changed", message, ref.id);
    }
    if (ref.assignedAgentId && context.actorId !== ref.assignedAgentId) {
      notify(userRoom(ref.assignedAgentId), "TICKET_STATUS_CHANGED", "Ticket status changed", message, ref.id);
    }
  }
  if (
    event === "ticket:priority_changed" &&
    ref.assignedAgentId &&
    context.actorId !== ref.assignedAgentId
  ) {
    notify(
      userRoom(ref.assignedAgentId),
      "TICKET_PRIORITY_CHANGED",
      "Ticket priority changed",
      `Priority is now ${context.priority ?? "updated"}.`,
      ref.id,
    );
  }
}

/**
 * Assignment event plus a personal notification for the new agent. The
 * previous agent is told to drop the ticket from their list.
 */
export function publishTicketAssigned(
  ticket: TicketLike,
  agentId: string,
  previousAgentId?: string | null,
): void {
  if (!getRealtimeServer()) return;
  const ref = ticketRef(ticket);
  publishTicketEvent(ticket, "ticket:assigned", { changedFields: ["assignedAgentId"] });
  notify(userRoom(agentId), "TICKET_ASSIGNED", "Ticket assigned", "A ticket was assigned to you.", ref.id);
  if (previousAgentId && previousAgentId !== agentId) {
    revokeTicketAccess(previousAgentId, ref.id);
    emit(userRoom(previousAgentId), "ticket:assigned", {
      ticketId: ref.id,
      action: "ticket:assigned",
      changedFields: ["assignedAgentId"],
      timestamp: now(),
    } satisfies TicketRealtimeEvent);
  }
}

/** Unassignment event. The previous agent refreshes their list. */
export function publishTicketUnassigned(ticket: TicketLike, previousAgentId?: string | null): void {
  if (!getRealtimeServer()) return;
  const ref = ticketRef(ticket);
  publishTicketEvent(ticket, "ticket:assigned", { changedFields: ["assignedAgentId"] });
  if (previousAgentId) {
    revokeTicketAccess(previousAgentId, ref.id);
    emit(userRoom(previousAgentId), "ticket:assigned", {
      ticketId: ref.id,
      action: "ticket:assigned",
      changedFields: ["assignedAgentId"],
      timestamp: now(),
    } satisfies TicketRealtimeEvent);
  }
}

/**
 * Comment event. Internal notes go to the staff room only; customers only ever
 * receive PUBLIC comments.
 */
export function publishCommentCreated(
  comment: {
    id: string;
    visibility: CommentVisibility;
    body: string;
    authorName?: string;
  },
  ticket: TicketLike,
  authorRole: "CUSTOMER" | "STAFF",
): void {
  if (!getRealtimeServer()) return;
  const ref = ticketRef(ticket);
  const payload: CommentRealtimeEvent = {
    ticketId: ref.id,
    commentId: comment.id,
    visibility: comment.visibility,
    ...(comment.authorName === undefined ? {} : { authorName: comment.authorName }),
    body: comment.body,
    timestamp: now(),
  };

  emit(ticketStaffRoom(ref.id), "comment:created", payload);

  if (comment.visibility !== "PUBLIC") {
    // Internal notes are staff-only and never reach a customer room.
    return;
  }
  emit(ticketCustomerRoom(ref.id), "comment:created", payload);

  if (authorRole === "CUSTOMER") {
    if (ref.assignedAgentId) {
      notify(userRoom(ref.assignedAgentId), "COMMENT_CREATED", "New customer reply", "A customer replied to a ticket.", ref.id);
    }
  } else {
    notify(userRoom(ref.customerId), "COMMENT_CREATED", "New reply", "The support team replied to your ticket.", ref.id);
  }
}

// Actions a customer is already allowed to read through the activity API.
// Kept in sync with activity.service.ts.
const CUSTOMER_VISIBLE_ACTIONS: readonly ActivityAction[] = [
  "TICKET_CREATED",
  "TICKET_STATUS_CHANGED",
  "TICKET_PRIORITY_CHANGED",
  "TICKET_UPDATED",
  "TICKET_RESOLVED",
  "TICKET_CLOSED",
];

/** Activity event with the same visibility split as the read API. */
export function publishActivity(activity: {
  _id?: { toString(): string } | null;
  ticketId?: { toString(): string } | null;
  action: ActivityAction;
  description: string;
}): void {
  const io = getRealtimeServer();
  if (!io || activity.ticketId == null || activity._id == null) return;

  const ticketId = activity.ticketId.toString();
  const payload: ActivityRealtimeEvent = {
    ticketId,
    activityId: activity._id.toString(),
    action: activity.action,
    description: activity.description,
    timestamp: now(),
  };
  emit(ticketStaffRoom(ticketId), "activity:created", payload);
  if (CUSTOMER_VISIBLE_ACTIONS.includes(activity.action)) {
    emit(ticketCustomerRoom(ticketId), "activity:created", payload);
  }
}

/**
 * Administrative directory change for tenant admins. The payload never
 * contains the changed record, credentials or private customer data.
 */
export function publishDirectoryChanged(
  tenantId: string,
  resource: DirectoryResource,
  action: DirectoryAction,
  id?: string,
): void {
  if (!getRealtimeServer()) return;
  const payload: DirectoryChangedPayload = {
    resource,
    action,
    ...(id === undefined ? {} : { id }),
    timestamp: now(),
  };
  emit(tenantStaffRoom(tenantId), "directory:changed", payload);
}

/**
 * Remove one user's live sockets from a ticket room after they lose access,
 * for example when a ticket is reassigned to another agent.
 */
export function revokeTicketAccess(userId: string, ticketId: string): void {
  const io = getRealtimeServer();
  if (!io) return;
  for (const socket of io.sockets.sockets.values()) {
    if (socket.data.userId !== userId) continue;
    socket.leave(ticketStaffRoom(ticketId));
    socket.leave(ticketCustomerRoom(ticketId));
    socket.data.ticketRooms.delete(ticketId);
  }
}

/** Drop every socket of a user whose account was deactivated. */
export function disconnectUser(userId: string): void {
  const io = getRealtimeServer();
  if (!io) return;
  io.in(userRoom(userId)).disconnectSockets(true);
}


