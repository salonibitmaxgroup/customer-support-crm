import { z } from "zod";
import {
  ACTIVITY_ACTION,
  ACTIVITY_ENTITY_TYPE,
  type ActivityAction,
  type ActivityEntityType,
} from "@crm/database";
import { OBJECT_ID_PATTERN } from "./ticket-validation.js";

const entityTypeSchema = z.enum(
  Object.values(ACTIVITY_ENTITY_TYPE) as [ActivityEntityType, ...ActivityEntityType[]],
);
const actionSchema = z.enum(
  Object.values(ACTIVITY_ACTION) as [ActivityAction, ...ActivityAction[]],
);

export const activityTicketParamsSchema = z.object({
  ticketId: z.string().regex(OBJECT_ID_PATTERN, "Ticket id is invalid"),
});

const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const ticketActivityListQuerySchema = paginationSchema;

export const activityListQuerySchema = paginationSchema.extend({
  entityType: entityTypeSchema.optional(),
  action: actionSchema.optional(),
  actorId: z.string().regex(OBJECT_ID_PATTERN, "Actor id is invalid").optional(),
});

export type TicketActivityListQueryInput = z.infer<typeof ticketActivityListQuerySchema>;
export type ActivityListQueryInput = z.infer<typeof activityListQuerySchema>;
