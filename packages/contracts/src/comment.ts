/**
 * Shared Ticket comment contracts.
 *
 * Pure TypeScript types and interfaces only. Keep this module independent of
 * databases, web frameworks and runtimes so every app can consume it.
 */

export type CommentVisibility = "PUBLIC" | "INTERNAL";

export type CommentAuthorRole = "SUPER_ADMIN" | "ADMIN" | "AGENT" | "CUSTOMER";

export interface CreateCommentInput {
  body: string;
  visibility?: CommentVisibility;
}

/** Safe author fields attached to a comment. Never includes private data. */
export interface CommentAuthorSummary {
  id: string;
  name: string;
  role: CommentAuthorRole;
}

export interface CommentResponse {
  id: string;
  ticketId: string;
  authorId: string;
  author?: CommentAuthorSummary;
  body: string;
  visibility: CommentVisibility;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedCommentsResponse {
  items: CommentResponse[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
