import { z } from "zod";
import { OBJECT_ID_PATTERN } from "./ticket-validation.js";

const conversationId = z
  .string()
  .regex(OBJECT_ID_PATTERN, "Conversation id is invalid");

const messageBody = z
  .string()
  .trim()
  .min(1, "Message is required")
  .max(5000, "Message is too long");

/**
 * Socket payload schemas. Identity, tenant and assigned agent are deliberately
 * absent: strict mode rejects them, and the server takes them from the
 * authenticated socket instead.
 */
export const liveChatRequestSchema = z
  .object({
    message: messageBody.optional(),
  })
  .strict();

export const liveChatAcceptSchema = z
  .object({
    conversationId,
  })
  .strict();

export const liveChatMessageSchema = z
  .object({
    conversationId,
    message: messageBody,
    clientMessageId: z.string().trim().min(1).max(120).optional(),
    attachmentIds: z.array(z.string().regex(OBJECT_ID_PATTERN)).max(5).optional(),
  })
  .strict();

export const liveChatEndSchema = z
  .object({
    conversationId,
  })
  .strict();

export const liveChatOpenSchema = liveChatEndSchema;

export const liveChatReceiptSchema = z
  .object({
    conversationId,
    messageIds: z.array(z.string().regex(OBJECT_ID_PATTERN)).min(1).max(100),
  })
  .strict();

export const liveChatTypingSchema = z
  .object({
    conversationId,
    isTyping: z.boolean(),
  })
  .strict();

export const LIVE_CHAT_REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;

export const liveChatReactionSchema = z
  .object({
    messageId: z.string().regex(OBJECT_ID_PATTERN, "Message id is invalid"),
    emoji: z.enum(LIVE_CHAT_REACTION_EMOJIS),
  })
  .strict();

export const liveChatSearchSchema = z
  .object({
    conversationId,
    query: z.string().trim().min(1, "Search text is required").max(200),
    page: z.number().int().min(1).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();

export type LiveChatRequestInput = z.infer<typeof liveChatRequestSchema>;
export type LiveChatAcceptInput = z.infer<typeof liveChatAcceptSchema>;
export type LiveChatMessageInput = z.infer<typeof liveChatMessageSchema>;
export type LiveChatEndInput = z.infer<typeof liveChatEndSchema>;
