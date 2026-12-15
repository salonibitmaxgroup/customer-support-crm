import {
  LIVE_CHAT_REACTION_EMOJIS,
  type LiveChatAgentSummary,
  type LiveChatAttachmentSummary,
  type LiveChatConversationSummary,
  type LiveChatCustomerSummary,
  type LiveChatLastMessage,
  type LiveChatMessageResponse,
  type LiveChatReactionEmoji,
  type LiveChatReactionSummary,
} from "@crm/contracts";
import type { LiveChatSenderRole, LiveChatStatus } from "@crm/database";

/**
 * Structural inputs. A full Mongoose document satisfies them, and tests can
 * use plain objects without a database.
 */
export interface SerializableLiveChatConversation {
  _id: { toString(): string };
  tenantId: { toString(): string };
  customerId: { toString(): string };
  assignedAgentId?: { toString(): string } | null;
  status: LiveChatStatus;
  acceptedAt?: Date | null;
  endedAt?: Date | null;
  lastMessageAt: Date;
  createdAt: Date;
}

export interface SerializableLiveChatMessage {
  _id: { toString(): string };
  conversationId: { toString(): string };
  senderId: { toString(): string };
  senderRole: LiveChatSenderRole;
  message: string;
  deliveredAt?: Date | null;
  readAt?: Date | null;
  reactions?: Array<{ emoji: string; userId: { toString(): string } }>;
  attachments?: Array<{
    attachmentId: { toString(): string };
    name: string;
    mimeType: string;
    size: number;
  }>;
  createdAt: Date;
}

const iso = (value: Date | null | undefined): string | undefined =>
  value == null ? undefined : value.toISOString();

const allowedReactions = new Set<string>(LIVE_CHAT_REACTION_EMOJIS);

/** Group stored reactions into compact badges. */
function toReactionSummaries(
  reactions: SerializableLiveChatMessage["reactions"],
): LiveChatReactionSummary[] {
  const grouped = new Map<LiveChatReactionEmoji, string[]>();
  for (const reaction of reactions ?? []) {
    if (!allowedReactions.has(reaction.emoji)) continue;
    const emoji = reaction.emoji as LiveChatReactionEmoji;
    const userIds = grouped.get(emoji) ?? [];
    const userId = reaction.userId.toString();
    if (!userIds.includes(userId)) userIds.push(userId);
    grouped.set(emoji, userIds);
  }
  return [...grouped.entries()].map(([emoji, userIds]) => ({
    emoji,
    count: userIds.length,
    userIds,
  }));
}

function toAttachmentSummaries(
  attachments: SerializableLiveChatMessage["attachments"],
): LiveChatAttachmentSummary[] {
  return (attachments ?? []).map((attachment) => ({
    id: attachment.attachmentId.toString(),
    name: attachment.name,
    mimeType: attachment.mimeType,
    size: attachment.size,
  }));
}

/** Build a safe conversation summary. Never spreads the source document. */
export function toLiveChatConversationSummary(
  conversation: SerializableLiveChatConversation,
  customer: LiveChatCustomerSummary,
  assignedAgent?: LiveChatAgentSummary,
  lastMessage?: LiveChatLastMessage,
): LiveChatConversationSummary {
  const acceptedAt = iso(conversation.acceptedAt);
  const endedAt = iso(conversation.endedAt);

  return {
    id: conversation._id.toString(),
    status: conversation.status,
    customer,
    ...(assignedAgent === undefined ? {} : { assignedAgent }),
    ...(lastMessage === undefined ? {} : { lastMessage }),
    createdAt: conversation.createdAt.toISOString(),
    ...(acceptedAt === undefined ? {} : { acceptedAt }),
    ...(endedAt === undefined ? {} : { endedAt }),
    lastMessageAt: conversation.lastMessageAt.toISOString(),
  };
}

/** Build the public message response. Never spreads the source document. */
export function toLiveChatMessageResponse(
  message: SerializableLiveChatMessage,
  senderName?: string,
): LiveChatMessageResponse {
  const deliveredAt = iso(message.deliveredAt);
  const readAt = iso(message.readAt);
  const reactions = toReactionSummaries(message.reactions);
  const attachments = toAttachmentSummaries(message.attachments);

  return {
    id: message._id.toString(),
    conversationId: message.conversationId.toString(),
    senderId: message.senderId.toString(),
    senderRole: message.senderRole,
    ...(senderName === undefined ? {} : { senderName }),
    message: message.message,
    createdAt: message.createdAt.toISOString(),
    ...(deliveredAt === undefined ? {} : { deliveredAt }),
    ...(readAt === undefined ? {} : { readAt }),
    ...(reactions.length === 0 ? {} : { reactions }),
    ...(attachments.length === 0 ? {} : { attachments }),
  };
}
