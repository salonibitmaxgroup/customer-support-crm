/**
 * Shared Ticket contracts.
 *
 * Pure TypeScript types and interfaces only. Keep this module independent of
 * databases, web frameworks and runtimes so every app can consume it.
 */

export type TicketStatus =
  | "OPEN"
  | "IN_PROGRESS"
  | "WAITING_FOR_CUSTOMER"
  | "RESOLVED"
  | "CLOSED";

export type TicketPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";

export type TicketChannel = "WEB" | "EMAIL" | "CHAT";

export interface CreateTicketInput {
  subject: string;
  description: string;
  priority?: TicketPriority;
  channel?: TicketChannel;
  /** Admin only: the customer the ticket is created for. */
  customerId?: string;
}

export interface UpdateTicketInput {
  subject?: string;
  description?: string;
  priority?: TicketPriority;
  status?: TicketStatus;
}

export interface AssignTicketInput {
  assignedAgentId: string;
}

/** Minimal user information attached to a ticket. */
export interface TicketUserSummary {
  id: string;
  name: string;
  email: string;
}

/** Latest public chat message, used by the agent inbox. */
export interface TicketLastMessage {
  body: string;
  createdAt: string;
}

export interface TicketResponse {
  id: string;
  tenantId: string;
  subject: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  channel: TicketChannel;
  customerId: string;
  assignedAgentId?: string;
  assignedAt?: string;
  resolvedAt?: string;
  createdAt: string;
  updatedAt: string;
  /** Present when the API could resolve the customer. */
  customer?: TicketUserSummary;
  /** Present only when the ticket is assigned. */
  assignedAgent?: TicketUserSummary;
  /** Present for agent inbox lists when a public message exists. */
  lastMessage?: TicketLastMessage;
}

export interface TicketListQuery {
  page?: number;
  limit?: number;
  status?: TicketStatus;
  priority?: TicketPriority;
  search?: string;
}

export interface PaginatedTicketsResponse {
  items: TicketResponse[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/**
 * Shared API error response shape used by all CRM endpoints.
 */
export interface ApiErrorResponse {
  statusCode: number;
  error: string;
  message: string;
  code?: string;
  details?: unknown;
}

