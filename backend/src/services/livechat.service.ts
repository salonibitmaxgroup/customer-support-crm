import type { TenantUserContext } from "@crm/auth";
import type {
  LiveChatAgentSummary,
  LiveChatAssignedPayload,
  LiveChatConversationSnapshot,
  LiveChatConversationSummary,
  LiveChatCustomerSummary,
  LiveChatEndedPayload,
  LiveChatIncomingPayload,
  LiveChatLastMessage,
  LiveChatMessageResponse,
  LiveChatReactionEmoji,
  LiveChatReactionSummary,
  LiveChatSearchHit,
} from "@crm/contracts";
import {
  LIVE_CHAT_ACTIVE_KEY,
  LIVE_CHAT_SENDER_ROLE,
  LIVE_CHAT_STATUS,
  LiveChatAttachmentModel,
  LiveChatConversationModel,
  LiveChatMessageModel,
  USER_ROLE,
  UserModel,
  type LiveChatAttachmentDocument,
  type LiveChatConversationDocument,
  type LiveChatMessageDocument,
} from "@crm/database";
import {
  toLiveChatConversationSummary,
  toLiveChatMessageResponse,
  type SerializableLiveChatConversation,
} from "../lib/serialize-livechat.js";
import type { LiveChatMessageInput, LiveChatRequestInput } from "../lib/livechat-validation.js";

/**
 * Live-chat domain rules.
 *
 * Every id used for authorization comes from the authenticated actor or from a
 * tenant-scoped database lookup, never from the client payload.
 */

type ConversationFilter = NonNullable<Parameters<typeof LiveChatConversationModel.findOne>[0]>;
type ConversationUpdateFilter = NonNullable<Parameters<typeof LiveChatConversationModel.updateOne>[0]>;
type MessageFilter = Parameters<typeof LiveChatMessageModel.find>[0];
type MessageUpdateFilter = NonNullable<Parameters<typeof LiveChatMessageModel.updateOne>[0]>;
type MessageManyFilter = NonNullable<Parameters<typeof LiveChatMessageModel.updateMany>[0]>;
type MessageDeleteFilter = NonNullable<Parameters<typeof LiveChatMessageModel.deleteOne>[0]>;
type AttachmentFilter = Parameters<typeof LiveChatAttachmentModel.find>[0];
type UserFilter = Parameters<typeof UserModel.find>[0];

const asConversationFilter = (filter: Record<string, unknown>): ConversationFilter =>
  filter as unknown as ConversationFilter;
const asConversationUpdateFilter = (filter: Record<string, unknown>): ConversationUpdateFilter =>
  filter as unknown as ConversationUpdateFilter;
const asMessageFilter = (filter: Record<string, unknown>): MessageFilter =>
  filter as unknown as MessageFilter;
const asMessageUpdateFilter = (filter: Record<string, unknown>): MessageUpdateFilter =>
  filter as unknown as MessageUpdateFilter;
const asMessageManyFilter = (filter: Record<string, unknown>): MessageManyFilter =>
  filter as unknown as MessageManyFilter;
const asMessageDeleteFilter = (filter: Record<string, unknown>): MessageDeleteFilter =>
  filter as unknown as MessageDeleteFilter;
const asAttachmentFilter = (filter: Record<string, unknown>): AttachmentFilter =>
  filter as unknown as AttachmentFilter;
const asUserFilter = (filter: Record<string, unknown>): UserFilter =>
  filter as unknown as UserFilter;

/** Upper bound on the restored transcript. */
const MAX_MESSAGES = 200;

const DUPLICATE_KEY = 11000;

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === DUPLICATE_KEY;

const forbidden = (): { ok: false; error: string } => ({ ok: false, error: "forbidden" });
const notFound = (): { ok: false; error: string } => ({ ok: false, error: "not_found" });

const isCustomer = (actor: TenantUserContext): boolean =>
  actor.role === USER_ROLE.CUSTOMER;
const isAgent = (actor: TenantUserContext): boolean => actor.role === USER_ROLE.AGENT;

interface ParticipantNames {
  customer: LiveChatCustomerSummary;
  customerEmail?: string;
  agent?: LiveChatAgentSummary;
}

interface SnapshotData {
  snapshot: LiveChatConversationSnapshot;
  customerEmail?: string;
}

const participantIds = (conversations: Array<{
  customerId: { toString(): string };
  assignedAgentId?: { toString(): string } | null;
}>): string[] => {
  const ids = new Set<string>();
  for (const conversation of conversations) {
    ids.add(conversation.customerId.toString());
    if (conversation.assignedAgentId) ids.add(conversation.assignedAgentId.toString());
  }
  return [...ids];
};

/** Load only the safe participant fields for a set of conversations. */
async function loadParticipants(
  conversations: Array<{
    customerId: { toString(): string };
    assignedAgentId?: { toString(): string } | null;
  }>,
): Promise<Map<string, { name: string; email: string }>> {
  const ids = participantIds(conversations);
  if (ids.length === 0) return new Map();

  const users = await UserModel.find(asUserFilter({ _id: { $in: ids } }));
  return new Map(
    users.map((user) => [user._id.toString(), { name: user.name, email: user.email }]),
  );
}

function namesFor(
  conversation: {
    customerId: { toString(): string };
    assignedAgentId?: { toString(): string } | null;
  },
  users: Map<string, { name: string; email: string }>,
): ParticipantNames {
  const customerId = conversation.customerId.toString();
  const customerUser = users.get(customerId);
  const customer: LiveChatCustomerSummary = {
    id: customerId,
    name: customerUser?.name ?? "Customer",
  };

  const agentId = conversation.assignedAgentId?.toString();
  const agentUser = agentId === undefined ? undefined : users.get(agentId);

  return {
    customer,
    ...(customerUser?.email === undefined ? {} : { customerEmail: customerUser.email }),
    ...(agentId === undefined
      ? {}
      : { agent: { id: agentId, name: agentUser?.name ?? "Support agent" } }),
  };
}

const lastMessageOf = (message: LiveChatMessageResponse | undefined): LiveChatLastMessage | undefined =>
  message === undefined
    ? undefined
    : {
        message: message.message,
        senderRole: message.senderRole,
        createdAt: message.createdAt,
      };

/**
 * Agent-facing notifications carry a summary, not the transcript. Only the
 * customer and the assigned agent may receive the full message history.
 */
const summaryWithoutTranscript = (
  snapshot: LiveChatConversationSnapshot,
): LiveChatConversationSummary => {
  const { messages, ...summary } = snapshot;
  void messages;
  return summary;
};

/** Restore the persisted transcript of one conversation, oldest first. */
async function loadMessages(
  conversation: SerializableLiveChatConversation,
  names: ParticipantNames,
): Promise<LiveChatMessageResponse[]> {
  const messages = await LiveChatMessageModel.find(
    asMessageFilter({
      tenantId: conversation.tenantId,
      conversationId: conversation._id,
    }),
  ).sort({ createdAt: 1 });

  const senderNames = new Map<string, string>([[names.customer.id, names.customer.name]]);
  if (names.agent) senderNames.set(names.agent.id, names.agent.name);

  return messages
    .slice(-MAX_MESSAGES)
    .map((message) =>
      toLiveChatMessageResponse(message, senderNames.get(message.senderId.toString())),
    );
}

async function loadSnapshot(conversation: SerializableLiveChatConversation): Promise<SnapshotData> {
  const users = await loadParticipants([conversation]);
  const names = namesFor(conversation, users);
  const messages = await loadMessages(conversation, names);
  const lastMessage = lastMessageOf(messages[messages.length - 1]);

  return {
    snapshot: {
      ...toLiveChatConversationSummary(
        conversation,
        names.customer,
        names.agent,
        lastMessage,
      ),
      messages,
    },
    ...(names.customerEmail === undefined ? {} : { customerEmail: names.customerEmail }),
  };
}

const summaryOf = (
  conversation: SerializableLiveChatConversation,
  users: Map<string, { name: string; email: string }>,
): LiveChatConversationSummary => {
  const names = namesFor(conversation, users);
  return toLiveChatConversationSummary(conversation, names.customer, names.agent);
};

export interface LiveChatAccessOutcome {
  ok: boolean;
  error?: string;
  conversation?: SerializableLiveChatConversation;
}

/**
 * Tenant-scoped membership check shared by receipts, typing, reactions,
 * search and attachments.
 */
export async function findLiveChatForParticipant(
  actor: TenantUserContext,
  conversationId: string,
): Promise<LiveChatAccessOutcome> {
  const conversation = await LiveChatConversationModel.findOne(
    asConversationFilter({ _id: conversationId, tenantId: actor.tenantId }),
  );
  if (!conversation) return notFound();

  const customerOwns =
    isCustomer(actor) && conversation.customerId.toString() === actor.userId;
  const agentOwns =
    isAgent(actor) && conversation.assignedAgentId?.toString() === actor.userId;
  if (!customerOwns && !agentOwns) return forbidden();

  return { ok: true, conversation };
}

export interface RequestLiveChatOutcome {
  ok: boolean;
  error?: string;
  conversation?: LiveChatConversationSnapshot;
  /** Present only for a newly created conversation. */
  incoming?: LiveChatIncomingPayload;
}

/**
 * Start a live chat or resume the customer's active one.
 * This never creates a ticket.
 */
export async function requestLiveChat(
  actor: TenantUserContext,
  input: LiveChatRequestInput,
): Promise<RequestLiveChatOutcome> {
  if (!isCustomer(actor)) return forbidden();

  const activeFilter = asConversationFilter({
    tenantId: actor.tenantId,
    customerId: actor.userId,
    status: { $in: [LIVE_CHAT_STATUS.WAITING, LIVE_CHAT_STATUS.ASSIGNED] },
  });

  const active = await LiveChatConversationModel.findOne(activeFilter);
  if (active) {
    const { snapshot } = await loadSnapshot(active);
    return { ok: true, conversation: snapshot };
  }
  if (input.message === undefined) {
    // Restore the latest conversation state after a refresh. An ended chat is
    // returned as history only; it is never rejoined or reopened.
    const [latest] = await LiveChatConversationModel.find(
      asConversationFilter({ tenantId: actor.tenantId, customerId: actor.userId }),
    )
      .sort({ createdAt: -1 })
      .limit(1);
    if (!latest) return { ok: true };
    const { snapshot } = await loadSnapshot(latest);
    return { ok: true, conversation: snapshot };
  }

  let conversation: LiveChatConversationDocument;
  try {
    // The unique partial index on {tenantId, customerId, activeKey} is the
    // authority: two tabs cannot both insert an active conversation.
    conversation = await LiveChatConversationModel.create({
      tenantId: actor.tenantId,
      customerId: actor.userId,
      status: LIVE_CHAT_STATUS.WAITING,
      activeKey: LIVE_CHAT_ACTIVE_KEY,
      lastMessageAt: new Date(),
    });
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    // Another tab won the race. Share its conversation and do not add a
    // second initial message.
    const existing = await LiveChatConversationModel.findOne(
      asConversationFilter({
        tenantId: actor.tenantId,
        customerId: actor.userId,
        activeKey: LIVE_CHAT_ACTIVE_KEY,
      }),
    );
    if (!existing) throw error;
    const { snapshot } = await loadSnapshot(existing);
    return { ok: true, conversation: snapshot };
  }

  let message: LiveChatMessageDocument;
  try {
    message = await LiveChatMessageModel.create({
      conversationId: conversation._id,
      tenantId: actor.tenantId,
      senderId: actor.userId,
      senderRole: LIVE_CHAT_SENDER_ROLE.CUSTOMER,
      message: input.message,
    });
  } catch (error) {
    // Compensating cleanup: never leave an empty WAITING chat behind when the
    // first message could not be persisted. Only remove the still-unclaimed
    // conversation this request created.
    await LiveChatConversationModel.deleteOne(
      asConversationFilter({
        _id: conversation._id,
        tenantId: actor.tenantId,
        status: LIVE_CHAT_STATUS.WAITING,
        assignedAgentId: null,
        activeKey: LIVE_CHAT_ACTIVE_KEY,
      }),
    ).catch(() => undefined);
    throw error;
  }

  await LiveChatConversationModel.updateOne(
    asConversationUpdateFilter({ _id: conversation._id, tenantId: actor.tenantId }),
    { $set: { lastMessageAt: message.createdAt } },
  );

  const { snapshot, customerEmail } = await loadSnapshot(conversation);
  return {
    ok: true,
    conversation: snapshot,
    incoming: {
      conversation: summaryWithoutTranscript(snapshot),
      ...(customerEmail === undefined ? {} : { customerEmail }),
      initialMessage: input.message,
    },
  };
}

export interface AcceptLiveChatOutcome {
  ok: boolean;
  error?: string;
  conversation?: LiveChatConversationSnapshot;
  assignedAgentName?: string;
  assigned?: LiveChatAssignedPayload;
}

/**
 * Accept a waiting conversation.
 *
 * The conditional update is the single source of truth: only one caller can
 * move WAITING -> ASSIGNED, so two simultaneous accepts cannot both win.
 */
export async function acceptLiveChat(
  actor: TenantUserContext,
  conversationId: string,
): Promise<AcceptLiveChatOutcome> {
  if (!isAgent(actor)) return forbidden();

  const acceptedAt = new Date();
  const updated = await LiveChatConversationModel.findOneAndUpdate(
    asConversationFilter({
      _id: conversationId,
      tenantId: actor.tenantId,
      status: LIVE_CHAT_STATUS.WAITING,
    }),
    {
      $set: {
        assignedAgentId: actor.userId,
        status: LIVE_CHAT_STATUS.ASSIGNED,
        acceptedAt,
      },
    },
    { new: true },
  );

  if (updated) {
    // The assignment is already won and must be reported as a success even
    // if the transcript cannot be loaded right now.
    let snapshot: LiveChatConversationSnapshot | undefined;
    try {
      snapshot = (await loadSnapshot(updated)).snapshot;
    } catch {
      snapshot = undefined;
    }

    const assignedAgentName = snapshot?.assignedAgent?.name ?? "Support agent";
    return {
      ok: true,
      ...(snapshot === undefined ? {} : { conversation: snapshot }),
      assignedAgentName,
      assigned: {
        conversationId,
        assignedAgentId: actor.userId,
        assignedAgentName,
        timestamp: acceptedAt.toISOString(),
      },
    };
  }

  const existing = await LiveChatConversationModel.findOne(
    asConversationFilter({ _id: conversationId, tenantId: actor.tenantId }),
  );
  if (!existing) return notFound();
  if (existing.status === LIVE_CHAT_STATUS.ENDED) return { ok: false, error: "ended" };

  const winner =
    existing.assignedAgentId == null ? null : await UserModel.findById(existing.assignedAgentId);
  return {
    ok: false,
    error: "already_assigned",
    ...(winner == null ? {} : { assignedAgentName: winner.name }),
  };
}

const messageResponse = async (
  message: {
    _id: { toString(): string };
    conversationId: { toString(): string };
    senderId: { toString(): string };
    senderRole: "CUSTOMER" | "AGENT";
    message: string;
    createdAt: Date;
  },
): Promise<LiveChatMessageResponse> => {
  const sender = await UserModel.findById(message.senderId);
  return toLiveChatMessageResponse(message, sender?.name);
};

export interface PostLiveChatMessageOutcome {
  ok: boolean;
  error?: string;
  message?: LiveChatMessageResponse;
}

/** Persist one message from the owning customer or the assigned agent. */
export async function postLiveChatMessage(
  actor: TenantUserContext,
  input: LiveChatMessageInput,
  /**
   * Called synchronously after the final active/ownership check, in the same
   * tick as the broadcast. Never called for an ended or reassigned chat.
   */
  onPersisted?: (message: LiveChatMessageResponse) => void,
): Promise<PostLiveChatMessageOutcome> {
  const conversation = await LiveChatConversationModel.findOne(
    asConversationFilter({ _id: input.conversationId, tenantId: actor.tenantId }),
  );
  if (!conversation) return notFound();

  const customerOwns = isCustomer(actor) && conversation.customerId.toString() === actor.userId;
  const agentOwns =
    isAgent(actor) && conversation.assignedAgentId?.toString() === actor.userId;
  if (!customerOwns && !agentOwns) return forbidden();
  if (conversation.status === LIVE_CHAT_STATUS.ENDED) return { ok: false, error: "ended" };

  const senderRole = customerOwns
    ? LIVE_CHAT_SENDER_ROLE.CUSTOMER
    : LIVE_CHAT_SENDER_ROLE.AGENT;

  // A retry with the same client id returns the stored message instead of
  // creating a second copy.
  if (input.clientMessageId !== undefined) {
    const existing = await LiveChatMessageModel.findOne(
      asMessageFilter({
        conversationId: conversation._id,
        clientMessageId: input.clientMessageId,
      }),
    );
    if (existing) {
      return { ok: true, message: await messageResponse(existing) };
    }
  }

  let attachmentDocs: LiveChatAttachmentDocument[] = [];
  if (input.attachmentIds !== undefined && input.attachmentIds.length > 0) {
    // Every attachment must belong to this conversation, this tenant and
    // this uploader. A client cannot attach someone else's upload.
    attachmentDocs = await LiveChatAttachmentModel.find(
      asAttachmentFilter({
        _id: { $in: input.attachmentIds },
        tenantId: actor.tenantId,
        conversationId: conversation._id,
        uploaderId: actor.userId,
      }),
    );
    if (attachmentDocs.length !== input.attachmentIds.length) return forbidden();
  }

  // Atomic claim: reserve activity only while the conversation is still
  // active and the sender is still the owner/assigned agent.
  const claimed = await LiveChatConversationModel.findOneAndUpdate(
    asConversationFilter({
      _id: conversation._id,
      tenantId: actor.tenantId,
      status: { $ne: LIVE_CHAT_STATUS.ENDED },
      ...(customerOwns
        ? { customerId: actor.userId }
        : { assignedAgentId: actor.userId }),
    }),
    { $set: { lastMessageAt: new Date() } },
    { new: true },
  );
  if (!claimed) {
    const latest = await LiveChatConversationModel.findOne(
      asConversationFilter({ _id: conversation._id, tenantId: actor.tenantId }),
    );
    return latest?.status === LIVE_CHAT_STATUS.ENDED
      ? { ok: false, error: "ended" }
      : forbidden();
  }

  try {
    const message = await LiveChatMessageModel.create({
      conversationId: conversation._id,
      tenantId: actor.tenantId,
      senderId: actor.userId,
      senderRole,
      message: input.message,
      ...(input.clientMessageId === undefined
        ? {}
        : { clientMessageId: input.clientMessageId }),
      attachments: attachmentDocs.map((attachment) => ({
        attachmentId: attachment._id,
        name: attachment.name,
        mimeType: attachment.mimeType,
        size: attachment.size,
      })),
    });

    // Resolve the sender BEFORE the final check. A lookup after the check
    // would let an end happen in between and still broadcast a late message.
    const sender = await UserModel.findById(actor.userId);
    const senderName = sender?.name;

    // Final check. Everything after this await is synchronous: the response is
    // built and the broadcast callback runs with no yield in between.
    const stillActive = await LiveChatConversationModel.findOne(
      asConversationFilter({ _id: conversation._id, tenantId: actor.tenantId }),
    );
    const stillMine =
      stillActive !== null &&
      (customerOwns
        ? stillActive.customerId.toString() === actor.userId
        : stillActive.assignedAgentId?.toString() === actor.userId);
    if (
      stillActive === null ||
      stillActive.status === LIVE_CHAT_STATUS.ENDED ||
      !stillMine
    ) {
      await LiveChatMessageModel.deleteOne(
        asMessageDeleteFilter({ _id: message._id, tenantId: actor.tenantId }),
      );
      return stillActive?.status === LIVE_CHAT_STATUS.ENDED
        ? { ok: false, error: "ended" }
        : forbidden();
    }

    const response = toLiveChatMessageResponse(message, senderName);
    onPersisted?.(response);
    return { ok: true, message: response };
  } catch (error) {
    if (input.clientMessageId !== undefined && isDuplicateKeyError(error)) {
      const existing = await LiveChatMessageModel.findOne(
        asMessageFilter({
          conversationId: conversation._id,
          clientMessageId: input.clientMessageId,
        }),
      );
      if (existing) return { ok: true, message: await messageResponse(existing) };
    }
    throw error;
  }
}

export interface EndLiveChatOutcome {
  ok: boolean;
  error?: string;
  ended?: LiveChatEndedPayload;
}

/** End a conversation. The owning customer, the assigned agent, or a tenant admin may end it. */
export async function endLiveChat(
  actor: TenantUserContext,
  conversationId: string,
): Promise<EndLiveChatOutcome> {
  const conversation = await LiveChatConversationModel.findOne(
    asConversationFilter({ _id: conversationId, tenantId: actor.tenantId }),
  );
  if (!conversation) return notFound();

  const customerOwns = isCustomer(actor) && conversation.customerId.toString() === actor.userId;
  const agentOwns =
    isAgent(actor) && conversation.assignedAgentId?.toString() === actor.userId;
  // A tenant administrator may close any conversation inside their tenant.
  const adminOwns = actor.role === USER_ROLE.ADMIN;
  if (!customerOwns && !agentOwns && !adminOwns) return forbidden();

  const endedAt = new Date();
  const updated = await LiveChatConversationModel.findOneAndUpdate(
    asConversationFilter({
      _id: conversationId,
      tenantId: actor.tenantId,
      status: { $ne: LIVE_CHAT_STATUS.ENDED },
      // Ownership is part of the atomic condition: a chat reassigned or
      // requeued after the read above cannot be ended by the old actor.
      ...(customerOwns
        ? { customerId: actor.userId }
        : agentOwns
          ? { assignedAgentId: actor.userId }
          : {}),
    }),
    {
      $set: {
        status: LIVE_CHAT_STATUS.ENDED,
        endedAt,
        // Release the active-conversation guard so the customer can start a
        // new chat. The partial unique index ignores null.
        activeKey: null,
      },
    },
    { new: true },
  );
  if (!updated) {
    const latest = await LiveChatConversationModel.findOne(
      asConversationFilter({ _id: conversationId, tenantId: actor.tenantId }),
    );
    if (!latest) return notFound();
    // Already ended by someone else is idempotent success.
    if (latest.status === LIVE_CHAT_STATUS.ENDED) return { ok: true };
    // Ownership changed between authorization and the update.
    return forbidden();
  }

  return {
    ok: true,
    ended: {
      conversationId,
      endedByRole: customerOwns ? LIVE_CHAT_SENDER_ROLE.CUSTOMER : LIVE_CHAT_SENDER_ROLE.AGENT,
      timestamp: endedAt.toISOString(),
    },
  };
}

export interface OpenLiveChatOutcome {
  ok: boolean;
  error?: string;
  conversation?: LiveChatConversationSnapshot;
}

/** Load one conversation for its owning customer or its assigned agent. */
export async function openLiveChat(
  actor: TenantUserContext,
  conversationId: string,
): Promise<OpenLiveChatOutcome> {
  const conversation = await LiveChatConversationModel.findOne(
    asConversationFilter({ _id: conversationId, tenantId: actor.tenantId }),
  );
  if (!conversation) return notFound();

  const customerOwns = isCustomer(actor) && conversation.customerId.toString() === actor.userId;
  const agentOwns =
    isAgent(actor) && conversation.assignedAgentId?.toString() === actor.userId;
  if (!customerOwns && !agentOwns) return forbidden();
  // An ended chat must not rejoin its realtime room.
  if (conversation.status === LIVE_CHAT_STATUS.ENDED) return { ok: false, error: "ended" };

  const { snapshot } = await loadSnapshot(conversation);
  return { ok: true, conversation: snapshot };
}

export interface SyncLiveChatOutcome {
  ok: boolean;
  error?: string;
  waiting?: LiveChatConversationSummary[];
  assigned?: LiveChatConversationSummary[];
  history?: LiveChatConversationSummary[];
}

/** Reconnect payload for an agent: waiting queue plus their active chats. */
export async function syncAgentLiveChats(
  actor: TenantUserContext,
): Promise<SyncLiveChatOutcome> {
  if (!isAgent(actor)) return forbidden();

  const [waiting, assigned, history] = await Promise.all([
    LiveChatConversationModel.find(
      asConversationFilter({ tenantId: actor.tenantId, status: LIVE_CHAT_STATUS.WAITING }),
    )
      .sort({ lastMessageAt: 1 })
      .limit(50),
    LiveChatConversationModel.find(
      asConversationFilter({
        tenantId: actor.tenantId,
        assignedAgentId: actor.userId,
        status: LIVE_CHAT_STATUS.ASSIGNED,
      }),
    )
      .sort({ lastMessageAt: -1 })
      .limit(20),
    LiveChatConversationModel.find(
      asConversationFilter({
        tenantId: actor.tenantId,
        assignedAgentId: actor.userId,
        status: LIVE_CHAT_STATUS.ENDED,
      }),
    )
      .sort({ endedAt: -1 })
      .limit(20),
  ]);

  const users = await loadParticipants([...waiting, ...assigned, ...history]);
  return {
    ok: true,
    waiting: waiting.map((conversation) => summaryOf(conversation, users)),
    assigned: assigned.map((conversation) => summaryOf(conversation, users)),
    history: history.map((conversation) => summaryOf(conversation, users)),
  };
}

export interface RequeueAgentLiveChatsOutcome {
  /** Fresh agent-facing notifications for the waiting queue. */
  incoming: LiveChatIncomingPayload[];
  /** Conversations that actually moved ASSIGNED -> WAITING. */
  requeuedConversationIds: string[];
}

/**
 * Recovery after the last socket of an assigned agent disconnects.
 *
 * Every conversation is moved back with a conditional update that still
 * requires the same agent and ASSIGNED status, so a chat that was ended or
 * accepted elsewhere in the meantime is left alone.
 */
export async function requeueAgentLiveChats(
  tenantId: string,
  agentId: string,
  /**
   * Checked after every await. The handler makes it false as soon as the agent
   * reconnects, so an in-flight requeue cannot outlive its disconnect.
   */
  shouldContinue: () => boolean = () => true,
): Promise<RequeueAgentLiveChatsOutcome> {
  if (!shouldContinue()) return { incoming: [], requeuedConversationIds: [] };

  const assigned = await LiveChatConversationModel.find(
    asConversationFilter({
      tenantId,
      assignedAgentId: agentId,
      status: LIVE_CHAT_STATUS.ASSIGNED,
    }),
  );
  if (!shouldContinue()) return { incoming: [], requeuedConversationIds: [] };

  const incoming: LiveChatIncomingPayload[] = [];
  const requeued: Array<{ id: { toString(): string }; acceptedAt?: Date | null }> = [];

  // Restore only if nobody else has taken the chat. The original accept time
  // is kept so a reconnect does not rewrite conversation history.
  const restore = async (item: {
    id: { toString(): string };
    acceptedAt?: Date | null;
  }): Promise<void> => {
    await LiveChatConversationModel.findOneAndUpdate(
      asConversationFilter({
        _id: item.id,
        tenantId,
        status: LIVE_CHAT_STATUS.WAITING,
        assignedAgentId: null,
      }),
      {
        $set: {
          status: LIVE_CHAT_STATUS.ASSIGNED,
          assignedAgentId: agentId,
          acceptedAt: item.acceptedAt ?? new Date(),
        },
      },
      { new: true },
    ).catch(() => undefined);
  };

  const restoreBatch = async (): Promise<void> => {
    for (const item of requeued) await restore(item);
    requeued.length = 0;
    // Nothing is requeued, so no stale queue notification may be emitted.
    incoming.length = 0;
  };

  for (const conversation of assigned) {
    if (!shouldContinue()) break;

    // Capture before the update: a restore must put the original time back.
    const acceptedAt = conversation.acceptedAt;
    const updated = await LiveChatConversationModel.findOneAndUpdate(
      asConversationFilter({
        _id: conversation._id,
        tenantId,
        assignedAgentId: agentId,
        status: LIVE_CHAT_STATUS.ASSIGNED,
      }),
      {
        $set: {
          status: LIVE_CHAT_STATUS.WAITING,
          assignedAgentId: null,
          acceptedAt: null,
        },
      },
      { new: true },
    );
    if (!updated) continue;

    if (!shouldContinue()) {
      // The agent reconnected while this update was in flight. Undo this one
      // and every earlier one in the same batch.
      requeued.push({ id: updated._id, acceptedAt });
      await restoreBatch();
      break;
    }

    requeued.push({ id: updated._id, acceptedAt });
    try {
      const { snapshot, customerEmail } = await loadSnapshot(updated);
      const last = snapshot.messages[snapshot.messages.length - 1];
      incoming.push({
        // Summary only: other agents never receive the transcript.
        conversation: summaryWithoutTranscript(snapshot),
        ...(customerEmail === undefined ? {} : { customerEmail }),
        ...(last === undefined ? {} : { initialMessage: last.message }),
      });
    } catch {
      // The chat is back in the queue even if its transcript cannot be
      // loaded right now; agents can still see it through sync.
    }
  }

  // A reconnect may land during the last transcript load.
  if (!shouldContinue()) await restoreBatch();

  return {
    incoming,
    requeuedConversationIds: requeued.map((item) => item.id.toString()),
  };
}

/** Active conversations a connected user participates in, for presence. */
export async function listRealtimeLiveChatsForUser(
  tenantId: string,
  userId: string,
): Promise<SerializableLiveChatConversation[]> {
  return LiveChatConversationModel.find(
    asConversationFilter({
      tenantId,
      status: { $in: [LIVE_CHAT_STATUS.WAITING, LIVE_CHAT_STATUS.ASSIGNED] },
      $or: [{ customerId: userId }, { assignedAgentId: userId }],
    }),
  ).limit(50);
}

export interface LiveChatReceiptOutcome {
  ok: boolean;
  error?: string;
  messageIds?: string[];
}

/**
 * Mark the other participant's messages delivered or read. Read also fills a
 * missing delivered timestamp, but never overwrites an existing one.
 */
export async function markLiveChatReceipts(
  actor: TenantUserContext,
  conversationId: string,
  messageIds: string[],
  status: "DELIVERED" | "READ",
): Promise<LiveChatReceiptOutcome> {
  const access = await findLiveChatForParticipant(actor, conversationId);
  if (!access.ok) return { ok: false, error: access.error };

  const at = new Date();
  const base = {
    _id: { $in: messageIds },
    tenantId: actor.tenantId,
    conversationId,
    // Only the recipient can acknowledge; never your own message.
    senderId: { $ne: actor.userId },
  };

  await LiveChatMessageModel.updateMany(
    asMessageManyFilter({ ...base, deliveredAt: null }),
    { $set: { deliveredAt: at } },
  );
  if (status === "READ") {
    await LiveChatMessageModel.updateMany(
      asMessageManyFilter({ ...base, readAt: null }),
      { $set: { readAt: at } },
    );
  }

  return { ok: true, messageIds };
}

export interface LiveChatReactionOutcome {
  ok: boolean;
  error?: string;
  conversationId?: string;
  messageId?: string;
  reactions?: LiveChatReactionSummary[];
}

/** Add or remove the actor's reaction. One user can react once per emoji. */
export async function toggleLiveChatReaction(
  actor: TenantUserContext,
  messageId: string,
  emoji: LiveChatReactionEmoji,
): Promise<LiveChatReactionOutcome> {
  const message = await LiveChatMessageModel.findOne(
    asMessageFilter({ _id: messageId, tenantId: actor.tenantId }),
  );
  if (!message) return notFound();

  const conversationId = message.conversationId.toString();
  const access = await findLiveChatForParticipant(actor, conversationId);
  if (!access.ok) return { ok: false, error: access.error };

  const mine = (message.reactions ?? []).some(
    (reaction) =>
      reaction.emoji === emoji && reaction.userId.toString() === actor.userId,
  );

  if (mine) {
    await LiveChatMessageModel.updateOne(
      asMessageUpdateFilter({ _id: messageId, tenantId: actor.tenantId, conversationId }),
      { $pull: { reactions: { emoji, userId: actor.userId } } },
    );
  } else {
    // The filter makes a simultaneous double click add at most one reaction.
    await LiveChatMessageModel.updateOne(
      asMessageUpdateFilter({
        _id: messageId,
        tenantId: actor.tenantId,
        conversationId,
        reactions: { $not: { $elemMatch: { emoji, userId: actor.userId } } },
      }),
      { $push: { reactions: { emoji, userId: actor.userId, createdAt: new Date() } } },
    );
  }

  const updated = await LiveChatMessageModel.findOne(
    asMessageFilter({ _id: messageId, tenantId: actor.tenantId }),
  );
  return {
    ok: true,
    conversationId,
    messageId,
    reactions:
      updated === null ? [] : (toLiveChatMessageResponse(updated).reactions ?? []),
  };
}

export interface LiveChatSearchOutcome {
  ok: boolean;
  error?: string;
  items?: LiveChatSearchHit[];
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
}

/**
 * Bounded case-insensitive substring search inside one authorized
 * conversation. The conversation scope always comes from the database.
 */
export async function searchLiveChatMessages(
  actor: TenantUserContext,
  conversationId: string,
  query: string,
  page = 1,
  limit = 20,
): Promise<LiveChatSearchOutcome> {
  const access = await findLiveChatForParticipant(actor, conversationId);
  if (!access.ok) return { ok: false, error: access.error };

  // Escape user input so it is matched literally, never as a regex.
  const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(escaped, "i");
  const filter = {
    tenantId: actor.tenantId,
    conversationId,
    message: pattern,
  };

  const [messages, total] = await Promise.all([
    LiveChatMessageModel.find(asMessageFilter(filter))
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    LiveChatMessageModel.countDocuments(asMessageFilter(filter)),
  ]);

  const senderIds = [...new Set(messages.map((message) => message.senderId.toString()))];
  const users =
    senderIds.length === 0
      ? []
      : await UserModel.find(asUserFilter({ _id: { $in: senderIds } }));
  const names = new Map(users.map((user) => [user._id.toString(), user.name]));

  return {
    ok: true,
    items: messages.map((message) => {
      const senderName = names.get(message.senderId.toString());
      return {
        messageId: message._id.toString(),
        message: message.message,
        senderRole: message.senderRole,
        ...(senderName === undefined ? {} : { senderName }),
        createdAt: message.createdAt.toISOString(),
      };
    }),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}
