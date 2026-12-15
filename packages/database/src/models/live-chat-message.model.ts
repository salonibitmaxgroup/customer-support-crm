import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

/** Who wrote a live-chat message. System transitions are not messages. */
export const LIVE_CHAT_SENDER_ROLE = {
  CUSTOMER: "CUSTOMER",
  AGENT: "AGENT",
} as const;

export type LiveChatSenderRole =
  (typeof LIVE_CHAT_SENDER_ROLE)[keyof typeof LIVE_CHAT_SENDER_ROLE];

/** Emoji accepted by the live-chat reaction API. */
export const LIVE_CHAT_REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;

export type LiveChatReactionEmoji = (typeof LIVE_CHAT_REACTION_EMOJIS)[number];

export interface LiveChatReaction {
  emoji: LiveChatReactionEmoji;
  userId: Types.ObjectId;
  createdAt: Date;
}

/** Metadata for an uploaded attachment. The bytes live in object storage. */
export interface LiveChatAttachmentMeta {
  attachmentId: Types.ObjectId;
  name: string;
  mimeType: string;
  size: number;
}

/** Shape of a live-chat message stored in MongoDB. */
export interface LiveChatMessage {
  conversationId: Types.ObjectId;
  tenantId: Types.ObjectId;
  senderId: Types.ObjectId;
  senderRole: LiveChatSenderRole;
  message: string;
  /** Client-generated id used to ignore an accidental retry. */
  clientMessageId?: string | null;
  /** Set when the recipient's client acknowledged receipt. */
  deliveredAt?: Date | null;
  /** Set only when the recipient had the conversation open and visible. */
  readAt?: Date | null;
  reactions: LiveChatReaction[];
  attachments: LiveChatAttachmentMeta[];
  createdAt: Date;
  updatedAt: Date;
}

export type LiveChatMessageDocument = HydratedDocument<LiveChatMessage>;

const reactionSchema = new Schema<LiveChatReaction>(
  {
    emoji: { type: String, required: true, enum: [...LIVE_CHAT_REACTION_EMOJIS] },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { _id: false },
);

const attachmentMetaSchema = new Schema<LiveChatAttachmentMeta>(
  {
    attachmentId: { type: Schema.Types.ObjectId, ref: "LiveChatAttachment", required: true },
    name: { type: String, required: true, trim: true, maxlength: 255 },
    mimeType: { type: String, required: true, trim: true, maxlength: 120 },
    size: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

export const liveChatMessageSchema = new Schema<LiveChatMessage>(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: "LiveChatConversation",
      required: true,
    },
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    senderId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    senderRole: {
      type: String,
      required: true,
      enum: Object.values(LIVE_CHAT_SENDER_ROLE),
    },
    message: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 5000,
    },
    clientMessageId: {
      type: String,
      trim: true,
      maxlength: 120,
      default: null,
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
    readAt: {
      type: Date,
      default: null,
    },
    reactions: {
      type: [reactionSchema],
      default: [],
    },
    attachments: {
      type: [attachmentMetaSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  },
);

// Conversation timeline inside one tenant.
liveChatMessageSchema.index({ tenantId: 1, conversationId: 1, createdAt: 1 });

// Fast restore of one conversation after refresh or reconnect.
liveChatMessageSchema.index({ conversationId: 1, createdAt: 1 });

// A retried client message is stored once per conversation.
liveChatMessageSchema.index(
  { conversationId: 1, clientMessageId: 1 },
  { unique: true, partialFilterExpression: { clientMessageId: { $type: "string" } } },
);

// Reuse an existing compiled model during hot reload instead of recompiling it.
export const LiveChatMessageModel: Model<LiveChatMessage> =
  (mongoose.models.LiveChatMessage as Model<LiveChatMessage> | undefined) ??
  mongoose.model<LiveChatMessage>("LiveChatMessage", liveChatMessageSchema);
