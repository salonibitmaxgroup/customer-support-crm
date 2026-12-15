import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

/**
 * Metadata for one uploaded live-chat attachment.
 *
 * The bytes live in the configured storage provider, never in MongoDB.
 */
export interface LiveChatAttachment {
  tenantId: Types.ObjectId;
  conversationId: Types.ObjectId;
  uploaderId: Types.ObjectId;
  /** Original, user-visible file name. */
  name: string;
  mimeType: string;
  size: number;
  /** Server-generated opaque storage key. Never accepted from a client. */
  storageKey: string;
  createdAt: Date;
  updatedAt: Date;
}

export type LiveChatAttachmentDocument = HydratedDocument<LiveChatAttachment>;

export const liveChatAttachmentSchema = new Schema<LiveChatAttachment>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: "LiveChatConversation",
      required: true,
    },
    uploaderId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    mimeType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    size: {
      type: Number,
      required: true,
      min: 1,
    },
    storageKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 512,
    },
  },
  { timestamps: true },
);

// One conversation's attachments inside one tenant.
liveChatAttachmentSchema.index({ tenantId: 1, conversationId: 1, createdAt: 1 });

// Storage keys are generated server-side and must be unique.
liveChatAttachmentSchema.index({ storageKey: 1 }, { unique: true });

// Reuse an existing compiled model during hot reload instead of recompiling it.
export const LiveChatAttachmentModel: Model<LiveChatAttachment> =
  (mongoose.models.LiveChatAttachment as Model<LiveChatAttachment> | undefined) ??
  mongoose.model<LiveChatAttachment>("LiveChatAttachment", liveChatAttachmentSchema);
