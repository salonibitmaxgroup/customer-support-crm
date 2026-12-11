import type { CommentAuthorSummary, CommentResponse } from "@crm/contracts";
import type { CommentVisibility } from "@crm/database";

/**
 * Structural comment input. A full Mongoose document satisfies it, and tests
 * can use plain objects without a database.
 */
export interface SerializableComment {
  _id: { toString(): string };
  ticketId: { toString(): string };
  authorId: { toString(): string };
  body: string;
  visibility: CommentVisibility;
  createdAt: Date;
  updatedAt: Date;
}

/** Build the public comment response. Never spreads the source document. */
export function toCommentResponse(
  comment: SerializableComment,
  author?: CommentAuthorSummary,
): CommentResponse {
  return {
    id: comment._id.toString(),
    ticketId: comment.ticketId.toString(),
    authorId: comment.authorId.toString(),
    ...(author === undefined ? {} : { author }),
    body: comment.body,
    visibility: comment.visibility,
    createdAt: comment.createdAt.toISOString(),
    updatedAt: comment.updatedAt.toISOString(),
  };
}
