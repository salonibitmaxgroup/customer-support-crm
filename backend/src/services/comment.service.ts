import type { TenantUserContext } from "@crm/auth";
import type {
  CommentAuthorSummary,
  CommentResponse,
  PaginatedCommentsResponse,
} from "@crm/contracts";
import {
  COMMENT_VISIBILITY,
  CommentModel,
  TicketModel,
  USER_ROLE,
  UserModel,
} from "@crm/database";
import { HttpError } from "../lib/http-error.js";
import { toCommentResponse } from "../lib/serialize-comment.js";
import { canAccessTicket } from "./ticket.service.js";
import { publishCommentCreated } from "../realtime/publisher.js";
import {
  notifyCustomerMessage,
  notifyPublicReply,
} from "../email/notification.service.js";
import type { CommentListQueryInput, CreateCommentBody } from "../lib/comment-validation.js";

/**
 * Mongoose casts string ids in queries, but its filter types expect ObjectId.
 * The cast is limited to query filters built only from validated input and
 * the authenticated context.
 */
type TicketFilter = Parameters<typeof TicketModel.findOne>[0];
type CommentFilter = Parameters<typeof CommentModel.find>[0];
type UserFilter = Parameters<typeof UserModel.findOne>[0];

const asTicketFilter = (filter: Record<string, unknown>): TicketFilter =>
  filter as unknown as TicketFilter;
const asCommentFilter = (filter: Record<string, unknown>): CommentFilter =>
  filter as unknown as CommentFilter;
const asUserFilter = (filter: Record<string, unknown>): UserFilter =>
  filter as unknown as UserFilter;

const ticketNotFound = (): HttpError => new HttpError(404, "NOT_FOUND", "Ticket not found");
const forbidden = (message: string): HttpError => new HttpError(403, "FORBIDDEN", message);

/**
 * Reuse the ticket access rules (customer ownership, agent assignment, admin
 * tenant-wide). Cross-tenant ids look exactly like missing tickets.
 */
async function requireAccessibleTicket(actor: TenantUserContext, ticketId: string) {
  const ticket = await TicketModel.findOne(
    asTicketFilter({ _id: ticketId, tenantId: actor.tenantId }),
  );
  if (!ticket || !canAccessTicket(actor, ticket)) throw ticketNotFound();
  return ticket;
}

/** Resolve safe author fields for a page of comments with one query. */
async function loadCommentAuthors(
  comments: Array<{ authorId: { toString(): string } }>,
): Promise<Map<string, CommentAuthorSummary>> {
  const ids = [...new Set(comments.map((comment) => comment.authorId.toString()))];
  if (ids.length === 0) return new Map();

  const users = await UserModel.find(asUserFilter({ _id: { $in: ids } })).select("name role");
  return new Map(
    users.map((user) => [
      user._id.toString(),
      { id: user._id.toString(), name: user.name, role: user.role },
    ]),
  );
}

export async function listComments(
  actor: TenantUserContext,
  ticketId: string,
  query: CommentListQueryInput,
): Promise<PaginatedCommentsResponse> {
  await requireAccessibleTicket(actor, ticketId);

  // Tenant isolation first; the shared customer-agent chat never shows
  // internal notes to customers or agents.
  const filter: Record<string, unknown> = {
    tenantId: actor.tenantId,
    ticketId,
  };
  if (actor.role === USER_ROLE.CUSTOMER || actor.role === USER_ROLE.AGENT) {
    filter.visibility = COMMENT_VISIBILITY.PUBLIC;
  }

  const { page, limit } = query;
  const [comments, total] = await Promise.all([
    CommentModel.find(asCommentFilter(filter))
      // Oldest first: a conversation reads top to bottom.
      .sort({ createdAt: 1 })
      .skip((page - 1) * limit)
      .limit(limit),
    CommentModel.countDocuments(asCommentFilter(filter)),
  ]);

  const authors = await loadCommentAuthors(comments);

  return {
    items: comments.map((comment) =>
      toCommentResponse(comment, authors.get(comment.authorId.toString())),
    ),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

export async function createComment(
  actor: TenantUserContext,
  ticketId: string,
  input: CreateCommentBody,
): Promise<CommentResponse> {
  const ticket = await requireAccessibleTicket(actor, ticketId);

  const visibility = input.visibility ?? COMMENT_VISIBILITY.PUBLIC;
  if (actor.role === USER_ROLE.CUSTOMER && visibility !== COMMENT_VISIBILITY.PUBLIC) {
    throw forbidden("Customers cannot create internal notes");
  }
  if (actor.role === USER_ROLE.AGENT && visibility !== COMMENT_VISIBILITY.PUBLIC) {
    throw forbidden("Agents can only send public messages from the ticket chat");
  }

  const comment = await CommentModel.create({
    // Never from the request body.
    tenantId: actor.tenantId,
    ticketId: ticket._id,
    authorId: actor.userId,
    body: input.body,
    visibility,
  });

  const author = await UserModel.findOne(asUserFilter({ _id: actor.userId })).select(
    "name role",
  );
  const authorSummary =
    author === null
      ? undefined
      : { id: author._id.toString(), name: author.name, role: author.role };

  publishCommentCreated(
    {
      id: comment._id.toString(),
      visibility: comment.visibility,
      body: comment.body,
      ...(authorSummary === undefined ? {} : { authorName: authorSummary.name }),
    },
    ticket,
    actor.role === USER_ROLE.CUSTOMER ? "CUSTOMER" : "STAFF",
  );

  // Internal notes never generate email. A staff reply emails the customer;
  // a customer message emails the support team. Both are fire-and-forget so
  // an email failure can never fail the saved comment.
  if (comment.visibility === COMMENT_VISIBILITY.PUBLIC) {
    if (actor.role === USER_ROLE.CUSTOMER) {
      void notifyCustomerMessage(ticket, {
        body: comment.body,
        commentId: comment._id.toString(),
      });
    } else {
      notifyPublicReply(ticket, {
        body: comment.body,
        authorRole: "STAFF",
        authorName: authorSummary?.name,
        commentId: comment._id.toString(),
      });
    }
  }

  return toCommentResponse(comment, authorSummary);
}



