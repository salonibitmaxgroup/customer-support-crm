import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

/** Lifecycle of a standalone live-chat conversation. */
export const LIVE_CHAT_STATUS = {
  WAITING: "WAITING",
  ASSIGNED: "ASSIGNED",
  ENDED: "ENDED",
} as const;

export type LiveChatStatus = (typeof LIVE_CHAT_STATUS)[keyof typeof LIVE_CHAT_STATUS];

/**
 * Guard value for the one active conversation a customer may have.
 * Ended conversations clear it so a new chat can start.
 */
export const LIVE_CHAT_ACTIVE_KEY = "ACTIVE";

/**
 * Shape of a live-chat conversation stored in MongoDB.
 * A live chat is deliberately independent of a ticket.
 */
export interface LiveChatConversation {
  tenantId: Types.ObjectId;
  customerId: Types.ObjectId;
  assignedAgentId?: Types.ObjectId | null;
  status: LiveChatStatus;
  /** "ACTIVE" while WAITING or ASSIGNED; null after the chat ends. */
  activeKey?: string | null;
  acceptedAt?: Date | null;
  endedAt?: Date | null;
  lastMessageAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type LiveChatConversationDocument = HydratedDocument<LiveChatConversation>;

export const liveChatConversationSchema = new Schema<LiveChatConversation>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    assignedAgentId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    status: {
      type: String,
      required: true,
      enum: Object.values(LIVE_CHAT_STATUS),
      default: LIVE_CHAT_STATUS.WAITING,
    },
    activeKey: {
      type: String,
      default: null,
    },
    acceptedAt: {
      type: Date,
      default: null,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    lastMessageAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
  },
  {
    timestamps: true,
  },
);

// Agent queue: waiting conversations in one tenant, newest activity first.
liveChatConversationSchema.index({ tenantId: 1, status: 1, lastMessageAt: -1 });

// Customer resume: the active conversation for one customer in one tenant.
liveChatConversationSchema.index({ tenantId: 1, customerId: 1, status: 1 });

// One active conversation per customer and tenant, enforced by MongoDB even
// when two browser tabs request a chat at the same moment. Ended chats clear
// activeKey, so they never block a new conversation.
liveChatConversationSchema.index(
  { tenantId: 1, customerId: 1, activeKey: 1 },
  {
    name: "livechat_active_conversation_unique",
    unique: true,
    partialFilterExpression: { activeKey: LIVE_CHAT_ACTIVE_KEY },
  },
);

// Agent resume: the conversations assigned to one agent.
liveChatConversationSchema.index({ tenantId: 1, assignedAgentId: 1, status: 1 });

// Reuse an existing compiled model during hot reload instead of recompiling it.
export const LiveChatConversationModel: Model<LiveChatConversation> =
  (mongoose.models.LiveChatConversation as Model<LiveChatConversation> | undefined) ??
  mongoose.model<LiveChatConversation>("LiveChatConversation", liveChatConversationSchema);
