import { z } from "zod";
import { COMMENT_VISIBILITY, type CommentVisibility } from "@crm/database";
import { OBJECT_ID_PATTERN } from "./ticket-validation.js";

const commentVisibilitySchema = z.enum(
  Object.values(COMMENT_VISIBILITY) as [CommentVisibility, ...CommentVisibility[]],
);

export const commentTicketParamsSchema = z.object({
  ticketId: z.string().regex(OBJECT_ID_PATTERN, "Ticket id is invalid"),
});

// authorId and tenantId are deliberately absent: they come from the
// authenticated context, and strict mode rejects them if a client sends them.
export const createCommentSchema = z
  .object({
    body: z.string().trim().min(1, "Comment is required").max(5000, "Comment is too long"),
    visibility: commentVisibilitySchema.optional(),
  })
  .strict();

export const commentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type CreateCommentBody = z.infer<typeof createCommentSchema>;
export type CommentListQueryInput = z.infer<typeof commentListQuerySchema>;
