import { z } from "zod";
import {
  TICKET_CHANNEL,
  TICKET_PRIORITY,
  TICKET_STATUS,
  type TicketChannel,
  type TicketPriority,
  type TicketStatus,
} from "@crm/database";

/** MongoDB ObjectId as a 24-character hex string. */
export const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;

const ticketStatusSchema = z.enum(
  Object.values(TICKET_STATUS) as [TicketStatus, ...TicketStatus[]],
);
const ticketPrioritySchema = z.enum(
  Object.values(TICKET_PRIORITY) as [TicketPriority, ...TicketPriority[]],
);
const ticketChannelSchema = z.enum(
  Object.values(TICKET_CHANNEL) as [TicketChannel, ...TicketChannel[]],
);

export const ticketIdParamsSchema = z.object({
  id: z.string().regex(OBJECT_ID_PATTERN, "Ticket id is invalid"),
});

// tenantId and customerId are deliberately absent: they come from the
// authenticated context, and strict mode rejects them if a client sends them.
export const createTicketSchema = z
  .object({
    subject: z.string().trim().min(1, "Subject is required").max(160, "Subject is too long"),
    description: z
      .string()
      .trim()
      .min(1, "Description is required")
      .max(10000, "Description is too long"),
    priority: ticketPrioritySchema.optional(),
    channel: ticketChannelSchema.optional(),
    // Admin only. Customers always create for themselves.
    customerId: z.string().regex(OBJECT_ID_PATTERN, "Customer id is invalid").optional(),
  })
  .strict();

export const updateTicketSchema = z
  .object({
    subject: z.string().trim().min(1, "Subject is required").max(160, "Subject is too long").optional(),
    description: z
      .string()
      .trim()
      .min(1, "Description is required")
      .max(10000, "Description is too long")
      .optional(),
    priority: ticketPrioritySchema.optional(),
    status: ticketStatusSchema.optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, {
    message: "At least one field is required",
  });

export const assignTicketSchema = z
  .object({
    assignedAgentId: z.string().regex(OBJECT_ID_PATTERN, "Agent id is invalid"),
  })
  .strict();

export const ticketListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: ticketStatusSchema.optional(),
  priority: ticketPrioritySchema.optional(),
  search: z.string().trim().min(1).max(200, "Search text is too long").optional(),
});

export type CreateTicketBody = z.infer<typeof createTicketSchema>;
export type UpdateTicketBody = z.infer<typeof updateTicketSchema>;
export type AssignTicketBody = z.infer<typeof assignTicketSchema>;
export type TicketListQueryInput = z.infer<typeof ticketListQuerySchema>;

