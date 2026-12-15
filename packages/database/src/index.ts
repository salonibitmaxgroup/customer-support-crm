import mongoose from "mongoose";

/**
 * Shared MongoDB connection module for server-side CRM services.
 * The caller passes the validated connection URI from @crm/config.
 */

// Mongoose readyState values: 0 disconnected, 1 connected, 2 connecting, 3 disconnecting.
const CONNECTED = 1;
const DISCONNECTED = 0;

// Tracks an in-flight connection so concurrent callers share one attempt.
let pendingConnection: Promise<void> | null = null;

// Strip anything that looks like a connection URI or credentials from a
// driver error message before it reaches logs.
const sanitize = (message: string): string =>
  message
    .replace(/mongodb(\+srv)?:\/\/[^\s"']+/gi, "[redacted-uri]")
    .replace(/\/\/[^@\s]+@/g, "//[redacted-credentials]@");

export async function connectDatabase(uri: string): Promise<void> {
  const trimmed = uri.trim();
  if (!trimmed) {
    throw new Error("MongoDB connection URI is empty");
  }

  // Reuse the established connection instead of opening another one.
  if (isDatabaseConnected()) {
    return;
  }

  // Reuse an in-flight attempt so parallel callers do not connect twice.
  if (pendingConnection) {
    await pendingConnection;
    return;
  }

  pendingConnection = (async () => {
    try {
      await mongoose.connect(trimmed);
      console.info("MongoDB connection established");
    } catch (error) {
      const reason = error instanceof Error ? sanitize(error.message) : "unknown error";
      throw new Error(`MongoDB connection failed: ${reason}`);
    } finally {
      pendingConnection = null;
    }
  })();

  await pendingConnection;
}

export async function disconnectDatabase(): Promise<void> {
  // Closing an already closed connection is unnecessary, so check first.
  if (mongoose.connection.readyState === DISCONNECTED) {
    return;
  }
  await mongoose.disconnect();
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === CONNECTED;
}

/**
 * Lightweight readiness probe. Returns false when the driver is disconnected,
 * when no database handle exists, or when the ping fails or times out.
 * The error is never surfaced: callers only need a boolean.
 */
export async function pingDatabase(timeoutMs = 2_000): Promise<boolean> {
  if (!isDatabaseConnected()) return false;
  const db = mongoose.connection.db;
  if (!db) return false;

  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      db.admin().ping(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Database ping timed out")), timeoutMs);
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export {
  TENANT_STATUS,
  TenantModel,
  tenantSchema,
  type Tenant,
  type TenantDocument,
  type TenantStatus,
} from "./models/tenant.model.js";

export {
  USER_ROLE,
  USER_STATUS,
  UserModel,
  userSchema,
  type User,
  type UserDocument,
  type UserRole,
  type UserStatus,
} from "./models/user.model.js";

export {
  TICKET_CHANNEL,
  TICKET_PRIORITY,
  TICKET_STATUS,
  TicketModel,
  ticketSchema,
  type Ticket,
  type TicketChannel,
  type TicketDocument,
  type TicketPriority,
  type TicketStatus,
} from "./models/ticket.model.js";
export {
  COMMENT_VISIBILITY,
  CommentModel,
  commentSchema,
  findLatestPublicComments,
  type Comment,
  type CommentDocument,
  type CommentVisibility,
  type LatestPublicComment,
} from "./models/comment.model.js";
export {
  ACTIVITY_ACTION,
  ACTIVITY_ENTITY_TYPE,
  ActivityModel,
  activitySchema,
  type Activity,
  type ActivityAction,
  type ActivityChange,
  type ActivityDocument,
  type ActivityEntityType,
} from "./models/activity.model.js";
export {
  EMAIL_PROVIDER,
  EmailConfigurationModel,
  emailConfigurationSchema,
  type EmailConfiguration,
  type EmailConfigurationDocument,
  type EmailNotificationPreferences,
  type EmailProviderName,
  type GoogleConfiguration,
  type SmtpConfiguration,
} from "./models/email-configuration.model.js";

export {
  PLATFORM_AUDIT_ACTION,
  PlatformAuditModel,
  platformAuditSchema,
  type PlatformAudit,
  type PlatformAuditAction,
  type PlatformAuditChange,
  type PlatformAuditDocument,
} from "./models/platform-audit.model.js";
export {
  TEAM_STATUS,
  TeamModel,
  teamSchema,
  type Team,
  type TeamDocument,
  type TeamStatus,
} from "./models/team.model.js";

export {
  LIVE_CHAT_ACTIVE_INDEX_NAME,
  LIVE_CHAT_COLLECTION_NAME,
  planActiveKeyBackfill,
  validateActiveIndex,
  verifyActiveIndex,
  type ActiveIndexCheck,
  type ActiveKeyBackfillPlan,
  type ActiveKeyDocument,
  type IndexSpecLike,
} from "./livechat-active-index.js";

export {
  LIVE_CHAT_ACTIVE_KEY,
  LIVE_CHAT_STATUS,
  LiveChatConversationModel,
  liveChatConversationSchema,
  type LiveChatConversation,
  type LiveChatConversationDocument,
  type LiveChatStatus,
} from "./models/live-chat-conversation.model.js";

export {
  LIVE_CHAT_REACTION_EMOJIS,
  LIVE_CHAT_SENDER_ROLE,
  LiveChatMessageModel,
  liveChatMessageSchema,
  type LiveChatAttachmentMeta,
  type LiveChatMessage,
  type LiveChatMessageDocument,
  type LiveChatReaction,
  type LiveChatReactionEmoji,
  type LiveChatSenderRole,
} from "./models/live-chat-message.model.js";

export {
  LiveChatAttachmentModel,
  liveChatAttachmentSchema,
  type LiveChatAttachment,
  type LiveChatAttachmentDocument,
} from "./models/live-chat-attachment.model.js";

export {
  ROUTING_ASSIGNMENT_MODE,
  RoutingSettingsModel,
  UNASSIGNED_HANDLING,
  routingSettingsSchema,
  type ChannelRoutingRule,
  type PriorityRoutingRule,
  type RoutingAssignmentMode,
  type RoutingSettings,
  type RoutingSettingsDocument,
  type UnassignedHandling,
} from "./models/routing-settings.model.js";

/** Cast a validated 24-hex id for aggregation pipelines, which skip casting. */
export const toObjectId = (value: string): mongoose.Types.ObjectId =>
  new mongoose.Types.ObjectId(value);


export {
  INBOUND_EMAIL_STATUS,
  InboundEmailModel,
  inboundEmailSchema,
  type InboundEmail,
  type InboundEmailDocument,
  type InboundEmailStatus,
} from "./models/inbound-email.model.js";

