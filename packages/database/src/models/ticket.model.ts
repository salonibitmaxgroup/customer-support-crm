import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

/**
 * Ticket lifecycle states.
 * RESOLVED and CLOSED keep their data; later services decide transitions.
 */
export const TICKET_STATUS = {
  OPEN: "OPEN",
  IN_PROGRESS: "IN_PROGRESS",
  WAITING_FOR_CUSTOMER: "WAITING_FOR_CUSTOMER",
  RESOLVED: "RESOLVED",
  CLOSED: "CLOSED",
} as const;

export type TicketStatus = (typeof TICKET_STATUS)[keyof typeof TICKET_STATUS];

/** How urgent a Ticket is. */
export const TICKET_PRIORITY = {
  LOW: "LOW",
  NORMAL: "NORMAL",
  HIGH: "HIGH",
  URGENT: "URGENT",
} as const;

export type TicketPriority = (typeof TICKET_PRIORITY)[keyof typeof TICKET_PRIORITY];

/** Where the Ticket came from. */
export const TICKET_CHANNEL = {
  WEB: "WEB",
  EMAIL: "EMAIL",
  CHAT: "CHAT",
} as const;

export type TicketChannel = (typeof TICKET_CHANNEL)[keyof typeof TICKET_CHANNEL];

/** Shape of a Ticket document stored in MongoDB. */
export interface Ticket {
  tenantId: Types.ObjectId;
  subject: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  channel: TicketChannel;
  customerId: Types.ObjectId;
  assignedAgentId?: Types.ObjectId;
  assignedAt?: Date;
  resolvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type TicketDocument = HydratedDocument<Ticket>;

export const ticketSchema = new Schema<Ticket>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    subject: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 10000,
    },
    status: {
      type: String,
      required: true,
      enum: Object.values(TICKET_STATUS),
      default: TICKET_STATUS.OPEN,
    },
    priority: {
      type: String,
      required: true,
      enum: Object.values(TICKET_PRIORITY),
      default: TICKET_PRIORITY.NORMAL,
    },
    channel: {
      type: String,
      required: true,
      enum: Object.values(TICKET_CHANNEL),
      default: TICKET_CHANNEL.WEB,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    assignedAgentId: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    assignedAt: {
      type: Date,
    },
    resolvedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  },
);

// Tenant inbox, newest first.
ticketSchema.index({ tenantId: 1, createdAt: -1 });

// Tenant queues filtered by status.
ticketSchema.index({ tenantId: 1, status: 1, updatedAt: -1 });

// Agent workload inside a tenant.
ticketSchema.index({ tenantId: 1, assignedAgentId: 1, status: 1 });

// Reuse an existing compiled model during hot reload instead of recompiling it.
export const TicketModel: Model<Ticket> =
  (mongoose.models.Ticket as Model<Ticket> | undefined) ??
  mongoose.model<Ticket>("Ticket", ticketSchema);
