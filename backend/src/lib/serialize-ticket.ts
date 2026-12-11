import type { TicketLastMessage, TicketResponse, TicketUserSummary } from "@crm/contracts";
import type {
  TicketChannel,
  TicketPriority,
  TicketStatus,
} from "@crm/database";

/**
 * Structural ticket input. A full Mongoose document satisfies it, and tests
 * can use plain objects without a database.
 */
export interface SerializableTicket {
  _id: { toString(): string };
  tenantId: { toString(): string };
  subject: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  channel: TicketChannel;
  customerId: { toString(): string };
  assignedAgentId?: { toString(): string } | null;
  assignedAt?: Date | null;
  resolvedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Related user names resolved by the service. */
export interface TicketResponseUsers {
  customer?: TicketUserSummary;
  assignedAgent?: TicketUserSummary;
}

/** Build the public ticket response. Never spreads the source document. */
export function toTicketResponse(
  ticket: SerializableTicket,
  users: TicketResponseUsers = {},
  lastMessage?: TicketLastMessage,
): TicketResponse {
  return {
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
    ...(users.customer === undefined ? {} : { customer: users.customer }),
    ...(users.assignedAgent === undefined ? {} : { assignedAgent: users.assignedAgent }),
    ...(lastMessage === undefined ? {} : { lastMessage }),
  };
}

