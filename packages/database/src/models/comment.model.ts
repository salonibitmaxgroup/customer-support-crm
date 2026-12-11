import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

/** Who is allowed to read a comment. */
export const COMMENT_VISIBILITY = {
  PUBLIC: "PUBLIC",
  INTERNAL: "INTERNAL",
} as const;

export type CommentVisibility =
  (typeof COMMENT_VISIBILITY)[keyof typeof COMMENT_VISIBILITY];

/** Shape of a ticket comment stored in MongoDB. */
export interface Comment {
  tenantId: Types.ObjectId;
  ticketId: Types.ObjectId;
  authorId: Types.ObjectId;
  body: string;
  visibility: CommentVisibility;
  createdAt: Date;
  updatedAt: Date;
}

export type CommentDocument = HydratedDocument<Comment>;

export const commentSchema = new Schema<Comment>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    ticketId: {
      type: Schema.Types.ObjectId,
      ref: "Ticket",
      required: true,
    },
    authorId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    body: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 5000,
    },
    visibility: {
      type: String,
      required: true,
      enum: Object.values(COMMENT_VISIBILITY),
      default: COMMENT_VISIBILITY.PUBLIC,
    },
  },
  {
    timestamps: true,
  },
);

// Conversation timeline for one ticket inside one tenant.
commentSchema.index({ tenantId: 1, ticketId: 1, createdAt: 1 });

// Customer-visible and internal notes filtered separately.
commentSchema.index({ tenantId: 1, ticketId: 1, visibility: 1 });

// Reuse an existing compiled model during hot reload instead of recompiling it.
export const CommentModel: Model<Comment> =
  (mongoose.models.Comment as Model<Comment> | undefined) ??
  mongoose.model<Comment>("Comment", commentSchema);

/** Latest public comment for one ticket. */
export interface LatestPublicComment {
  ticketId: string;
  body: string;
  createdAt: Date;
}

/** Resolve the latest public comment per ticket with one aggregation. */
export async function findLatestPublicComments(
  tenantId: string,
  ticketIds: string[],
): Promise<Map<string, LatestPublicComment>> {
  if (ticketIds.length === 0) return new Map();

  const rows = await CommentModel.aggregate<{
    _id: Types.ObjectId;
    body: string;
    createdAt: Date;
  }>([
    {
      $match: {
        tenantId: new mongoose.Types.ObjectId(tenantId),
        ticketId: { $in: ticketIds.map((id) => new mongoose.Types.ObjectId(id)) },
        visibility: COMMENT_VISIBILITY.PUBLIC,
      },
    },
    { $sort: { createdAt: -1 } },
    {
      $group: {
        _id: "$ticketId",
        body: { $first: "$body" },
        createdAt: { $first: "$createdAt" },
      },
    },
  ]);

  return new Map(
    rows.map((row) => [
      row._id.toString(),
      { ticketId: row._id.toString(), body: row.body, createdAt: row.createdAt },
    ]),
  );
}
