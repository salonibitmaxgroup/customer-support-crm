import type { TenantUserContext } from "@crm/auth";
import type { LiveChatMessageEvent } from "@crm/contracts";
import {
  liveChatAcceptSchema,
  liveChatEndSchema,
  liveChatMessageSchema,
  liveChatOpenSchema,
  liveChatReactionSchema,
  liveChatReceiptSchema,
  liveChatRequestSchema,
  liveChatSearchSchema,
  liveChatTypingSchema,
} from "../lib/livechat-validation.js";
import {
  acceptLiveChat,
  endLiveChat,
  findLiveChatForParticipant,
  listRealtimeLiveChatsForUser,
  markLiveChatReceipts,
  openLiveChat,
  postLiveChatMessage,
  requestLiveChat,
  requeueAgentLiveChats,
  searchLiveChatMessages,
  syncAgentLiveChats,
  toggleLiveChatReaction,
} from "../services/livechat.service.js";
import {
  DEFAULT_LIVE_CHAT_RATE_LIMITS,
  LiveChatRateLimiter,
  type LiveChatLimitedEvent,
  type LiveChatRateLimitConfig,
  type RateLimitDecision,
} from "./rate-limit.js";
import { liveChatRoom, tenantAgentsRoom, userRoom } from "./room-names.js";
import type { RealtimeServer, SocketData } from "./realtime-server.js";

const actorOf = (socket: { data: SocketData }): TenantUserContext | null => {
  if (socket.data.tenantId === undefined) return null;
  return {
    userId: socket.data.userId,
    role: socket.data.role,
    tenantId: socket.data.tenantId,
  } as TenantUserContext;
};

const errorResult = (error?: string): { ok: false; error: string } => ({
  ok: false,
  error: error ?? "unavailable",
});

const rateLimitedResult = (
  decision: Extract<RateLimitDecision, { allowed: false }>,
): { ok: false; error: "rate_limited"; retryAfterMs: number } => ({
  ok: false,
  error: "rate_limited",
  retryAfterMs: decision.retryAfterMs,
});

export interface LiveChatHandlerOptions {
  /** Grace period before an assigned chat is requeued after the last tab closes. */
  requeueDelayMs?: number;
  /** How long a typing indicator lives without a new event. */
  typingTimeoutMs?: number;
  rateLimit?: LiveChatRateLimitConfig;
  /**
   * Deployment readiness, for example the verified active-conversation index.
   * When it returns false, live-chat events answer "unavailable".
   */
  isAvailable?: () => boolean;
  /** Receives handler failures. Never receives message contents. */
  logError?: (event: string, error: unknown) => void;
}

const DEFAULT_REQUEUE_DELAY_MS = 30_000;

const userIdKey = (data: SocketData): string =>
  `${data.tenantId ?? "platform"}:${data.userId}`;

/**
 * Live-chat Socket.IO handlers.
 *
 * Authentication already ran in socket-auth. Every payload is validated, and
 * authorization is re-done against tenant-scoped database records.
 *
 * Agent availability: an authenticated AGENT socket joins
 * `tenant:<id>:agents`. An agent is available while at least one of their
 * sockets is connected; a disconnect removes only that socket from the room.
 * ADMIN and CUSTOMER sockets never join it.
 */
export function registerLiveChatHandlers(
  io: RealtimeServer,
  options: LiveChatHandlerOptions = {},
): () => void {
  const requeueDelayMs = options.requeueDelayMs ?? DEFAULT_REQUEUE_DELAY_MS;
  const typingTimeoutMs = options.typingTimeoutMs ?? 4000;
  const isAvailable = options.isAvailable ?? (() => true);
  const limiter = new LiveChatRateLimiter(options.rateLimit ?? DEFAULT_LIVE_CHAT_RATE_LIMITS);
  const logError =
    options.logError ??
    ((event: string, error: unknown) => {
      console.error(
        `[livechat] ${event} failed: ${error instanceof Error ? error.message : "unknown error"}`,
      );
    });
  const requeueTimers = new Map<string, ReturnType<typeof setTimeout>>();
  // Bumped on every reconnect. An in-flight requeue from an older generation
  // can never outlive the disconnect that started it.
  const generations = new Map<string, number>();
  let disposed = false;

  // Typing is ephemeral: timers only, never a database write.
  const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const typingBySocket = new Map<string, Set<string>>();
  const typingKey = (conversationId: string, userId: string): string =>
    `${conversationId}:${userId}`;

  const emitTyping = (
    conversationId: string,
    userId: string,
    role: "CUSTOMER" | "AGENT",
    isTyping: boolean,
  ): void => {
    io.to(liveChatRoom(conversationId)).emit("livechat:typing:update", {
      conversationId,
      userId,
      role,
      isTyping,
    });
  };

  const stopTyping = (
    conversationId: string,
    userId: string,
    role: "CUSTOMER" | "AGENT",
  ): void => {
    const key = typingKey(conversationId, userId);
    if (!typingTimers.has(key)) return;
    const timer = typingTimers.get(key);
    if (timer !== undefined) clearTimeout(timer);
    typingTimers.delete(key);
    emitTyping(conversationId, userId, role, false);
  };

  const startTyping = (
    socketId: string,
    conversationId: string,
    userId: string,
    role: "CUSTOMER" | "AGENT",
  ): void => {
    const key = typingKey(conversationId, userId);
    const keys = typingBySocket.get(socketId) ?? new Set<string>();
    keys.add(key);
    typingBySocket.set(socketId, keys);

    const existing = typingTimers.get(key);
    if (existing !== undefined) clearTimeout(existing);
    const timer = setTimeout(() => {
      typingTimers.delete(key);
      emitTyping(conversationId, userId, role, false);
    }, typingTimeoutMs);
    timer.unref?.();
    typingTimers.set(key, timer);
  };

  const announcePresence = (
    tenantId: string,
    conversationId: string,
    userId: string,
    role: "CUSTOMER" | "AGENT",
    online: boolean,
    lastSeenAt?: string,
  ): void => {
    const payload = {
      conversationId,
      userId,
      role,
      online,
      ...(lastSeenAt === undefined ? {} : { lastSeenAt }),
    };
    io.to(liveChatRoom(conversationId)).emit("livechat:presence", payload);
    // Agents need customer presence for the waiting queue too.
    if (role === "CUSTOMER") {
      io.to(tenantAgentsRoom(tenantId)).emit("livechat:presence", payload);
    }
  };

  const announceConversationPresence = (
    tenantId: string,
    conversation: {
      id: string;
      customer: { id: string };
      assignedAgent?: { id: string };
    },
  ): void => {
    const participants: Array<{ id: string; role: "CUSTOMER" | "AGENT" }> = [
      { id: conversation.customer.id, role: "CUSTOMER" },
      ...(conversation.assignedAgent === undefined
        ? []
        : [{ id: conversation.assignedAgent.id, role: "AGENT" as const }]),
    ];
    for (const participant of participants) {
      announcePresence(
        tenantId,
        conversation.id,
        participant.id,
        participant.role,
        limiter.socketCount(`${tenantId}:${participant.id}`) > 0,
      );
    }
  };

  const announceOffline = async (
    tenantId: string,
    userId: string,
    role: SocketData["role"],
  ): Promise<void> => {
    if (role !== "CUSTOMER" && role !== "AGENT") return;
    try {
      const conversations = await listRealtimeLiveChatsForUser(tenantId, userId);
      const lastSeenAt = new Date().toISOString();
      for (const conversation of conversations) {
        announcePresence(
          tenantId,
          conversation._id.toString(),
          userId,
          role,
          false,
          lastSeenAt,
        );
      }
    } catch {
      // Presence is best effort and never blocks a disconnect.
    }
  };

  const cancelRequeue = (userKey: string): void => {
    const timer = requeueTimers.get(userKey);
    if (timer === undefined) return;
    clearTimeout(timer);
    requeueTimers.delete(userKey);
  };

  const requeueAfterDisconnect = async (
    tenantId: string,
    agentId: string,
    userKey: string,
    generation: number,
  ): Promise<void> => {
    const shouldContinue = (): boolean =>
      !disposed &&
      generations.get(userKey) === generation &&
      limiter.socketCount(userKey) === 0;

    try {
      const { incoming, requeuedConversationIds } = await requeueAgentLiveChats(
        tenantId,
        agentId,
        shouldContinue,
      );
      if (!shouldContinue()) return;
      for (const conversationId of requeuedConversationIds) {
        io.to(liveChatRoom(conversationId)).emit("livechat:requeued", {
          conversationId,
          timestamp: new Date().toISOString(),
        });
      }
      for (const payload of incoming) {
        io.to(tenantAgentsRoom(tenantId)).emit("livechat:incoming", payload);
      }
    } catch {
      // Best effort: agents can still find the queue through sync.
    }
  };

  const scheduleRequeue = (
    tenantId: string,
    agentId: string,
    userKey: string,
    generation: number,
  ): void => {
    cancelRequeue(userKey);
    const timer = setTimeout(() => {
      requeueTimers.delete(userKey);
      void requeueAfterDisconnect(tenantId, agentId, userKey, generation);
    }, requeueDelayMs);
    // A recovery timer must never keep the process alive.
    timer.unref?.();
    requeueTimers.set(userKey, timer);
  };

  io.on("connection", (socket) => {
    const userKey = userIdKey(socket.data);
    // A reconnect invalidates any in-flight requeue from the previous
    // disconnect and cancels the pending timer.
    generations.set(userKey, (generations.get(userKey) ?? 0) + 1);
    limiter.connect(userKey, socket.id);
    cancelRequeue(userKey);

    if (socket.data.role === "AGENT" && socket.data.tenantId) {
      socket.join(tenantAgentsRoom(socket.data.tenantId));
    }

    const checkLimit = (event: LiveChatLimitedEvent): RateLimitDecision =>
      limiter.check(userKey, socket.id, event);

    socket.on("disconnect", () => {
      const remaining = limiter.disconnect(userKey, socket.id);

      // A closed tab can never leave a typing indicator stuck on.
      const typingKeys = typingBySocket.get(socket.id);
      if (typingKeys) {
        const role = socket.data.role === "AGENT" ? "AGENT" : "CUSTOMER";
        for (const key of typingKeys) {
          const separator = key.indexOf(":");
          const conversationId = key.slice(0, separator);
          stopTyping(conversationId, socket.data.userId, role);
        }
        typingBySocket.delete(socket.id);
      }

      // Offline only when the last tab is gone.
      if (remaining === 0 && socket.data.tenantId) {
        void announceOffline(socket.data.tenantId, socket.data.userId, socket.data.role);
      }

      if (
        !disposed &&
        remaining === 0 &&
        socket.data.role === "AGENT" &&
        socket.data.tenantId
      ) {
        scheduleRequeue(
          socket.data.tenantId,
          socket.data.userId,
          userKey,
          generations.get(userKey) ?? 0,
        );
      }
    });

    socket.on("livechat:request", async (payload, ack) => {
      try {
        const limit = checkLimit("livechat:request");
        if (!limit.allowed) {
          ack?.(rateLimitedResult(limit));
          return;
        }
        if (!isAvailable()) {
          ack?.(errorResult("unavailable"));
          return;
        }
        const parsed = liveChatRequestSchema.safeParse(payload ?? {});
        if (!parsed.success) {
          ack?.(errorResult("invalid_payload"));
          return;
        }
        const actor = actorOf(socket);
        if (!actor) {
          ack?.(errorResult("forbidden"));
          return;
        }

        const outcome = await requestLiveChat(actor, parsed.data);
        if (!outcome.ok) {
          ack?.(errorResult(outcome.error));
          return;
        }
        if (!outcome.conversation) {
          // No active chat and no first message: a harmless resume probe.
          ack?.({ ok: true });
          return;
        }

        // Ended conversations are history: never rejoin their room.
        if (outcome.conversation.status !== "ENDED") {
          // The room is joined only after the database authorized ownership.
          socket.join(liveChatRoom(outcome.conversation.id));
          announceConversationPresence(actor.tenantId, outcome.conversation);
        }
        if (outcome.incoming) {
          io.to(tenantAgentsRoom(actor.tenantId)).emit("livechat:incoming", outcome.incoming);
        }
        ack?.({ ok: true, conversation: outcome.conversation });
      } catch (error) {
        logError("livechat", error);
        ack?.(errorResult());
      }
    });

    socket.on("livechat:accept", async (payload, ack) => {
      try {
        const limit = checkLimit("livechat:accept");
        if (!limit.allowed) {
          ack?.(rateLimitedResult(limit));
          return;
        }
        if (!isAvailable()) {
          ack?.(errorResult("unavailable"));
          return;
        }
        const parsed = liveChatAcceptSchema.safeParse(payload);
        if (!parsed.success) {
          ack?.(errorResult("invalid_payload"));
          return;
        }
        const actor = actorOf(socket);
        if (!actor) {
          ack?.(errorResult("forbidden"));
          return;
        }

        const outcome = await acceptLiveChat(actor, parsed.data.conversationId);
        if (!outcome.ok || !outcome.assigned) {
          ack?.({
            ...errorResult(outcome.error),
            ...(outcome.assignedAgentName === undefined
              ? {}
              : { assignedAgentName: outcome.assignedAgentName }),
          });
          return;
        }

        const room = liveChatRoom(parsed.data.conversationId);
        // Every browser connection of the winning agent follows the chat.
        io.in(userRoom(actor.userId)).socketsJoin(room);
        if (outcome.conversation) {
          announceConversationPresence(actor.tenantId, outcome.conversation);
        }
        io.to(tenantAgentsRoom(actor.tenantId)).emit("livechat:assigned", outcome.assigned);
        // The customer sees who accepted.
        io.to(room).emit("livechat:assigned", outcome.assigned);
        ack?.({
          ok: true,
          ...(outcome.conversation === undefined
            ? {}
            : { conversation: outcome.conversation }),
          ...(outcome.assignedAgentName === undefined
            ? {}
            : { assignedAgentName: outcome.assignedAgentName }),
        });
      } catch (error) {
        logError("livechat", error);
        ack?.(errorResult());
      }
    });

    socket.on("livechat:message", async (payload, ack) => {
      try {
        const limit = checkLimit("livechat:message");
        if (!limit.allowed) {
          ack?.(rateLimitedResult(limit));
          return;
        }
        if (!isAvailable()) {
          ack?.(errorResult("unavailable"));
          return;
        }
        const parsed = liveChatMessageSchema.safeParse(payload);
        if (!parsed.success) {
          ack?.(errorResult("invalid_payload"));
          return;
        }
        const actor = actorOf(socket);
        if (!actor) {
          ack?.(errorResult("forbidden"));
          return;
        }

        const outcome = await postLiveChatMessage(actor, parsed.data, (message) => {
          // Runs in the same tick as the final authorization/status check.
          // The sender is not re-joined here: an ended room stays ended.
          const event: LiveChatMessageEvent = {
            conversationId: parsed.data.conversationId,
            message,
          };
          // Sending stops the sender's typing indicator.
          stopTyping(
            parsed.data.conversationId,
            actor.userId,
            actor.role === "AGENT" ? "AGENT" : "CUSTOMER",
          );
          io.to(liveChatRoom(parsed.data.conversationId)).emit("livechat:message:new", event);
        });
        if (!outcome.ok || !outcome.message) {
          ack?.(errorResult(outcome.error));
          return;
        }
        ack?.({ ok: true, message: outcome.message });
      } catch (error) {
        logError("livechat", error);
        ack?.(errorResult());
      }
    });

    socket.on("livechat:end", async (payload, ack) => {
      try {
        const limit = checkLimit("livechat:end");
        if (!limit.allowed) {
          ack?.(rateLimitedResult(limit));
          return;
        }
        if (!isAvailable()) {
          ack?.(errorResult("unavailable"));
          return;
        }
        const parsed = liveChatEndSchema.safeParse(payload);
        if (!parsed.success) {
          ack?.(errorResult("invalid_payload"));
          return;
        }
        const actor = actorOf(socket);
        if (!actor) {
          ack?.(errorResult("forbidden"));
          return;
        }

        const outcome = await endLiveChat(actor, parsed.data.conversationId);
        if (!outcome.ok) {
          ack?.(errorResult(outcome.error));
          return;
        }

        if (outcome.ended) {
          const room = liveChatRoom(parsed.data.conversationId);
          io.to(room).emit("livechat:ended", outcome.ended);
          // Agents remove the chat from their queue.
          io.to(tenantAgentsRoom(actor.tenantId)).emit("livechat:ended", outcome.ended);
          io.in(room).socketsLeave(room);
        }
        ack?.({ ok: true });
      } catch (error) {
        logError("livechat", error);
        ack?.(errorResult());
      }
    });

    socket.on("livechat:open", async (payload, ack) => {
      try {
        const limit = checkLimit("livechat:open");
        if (!limit.allowed) {
          ack?.(rateLimitedResult(limit));
          return;
        }
        if (!isAvailable()) {
          ack?.(errorResult("unavailable"));
          return;
        }
        const parsed = liveChatOpenSchema.safeParse(payload);
        if (!parsed.success) {
          ack?.(errorResult("invalid_payload"));
          return;
        }
        const actor = actorOf(socket);
        if (!actor) {
          ack?.(errorResult("forbidden"));
          return;
        }

        const outcome = await openLiveChat(actor, parsed.data.conversationId);
        if (!outcome.ok || !outcome.conversation) {
          ack?.(errorResult(outcome.error));
          return;
        }

        socket.join(liveChatRoom(outcome.conversation.id));
        announceConversationPresence(actor.tenantId, outcome.conversation);
        ack?.({ ok: true, conversation: outcome.conversation });
      } catch (error) {
        logError("livechat", error);
        ack?.(errorResult());
      }
    });

    socket.on("livechat:sync", async (ack) => {
      try {
        const limit = checkLimit("livechat:sync");
        if (!limit.allowed) {
          ack?.(rateLimitedResult(limit));
          return;
        }
        if (!isAvailable()) {
          ack?.(errorResult("unavailable"));
          return;
        }
        const actor = actorOf(socket);
        if (!actor) {
          ack?.(errorResult("forbidden"));
          return;
        }

        const outcome = await syncAgentLiveChats(actor);
        if (!outcome.ok) {
          ack?.(errorResult(outcome.error));
          return;
        }

        // Rejoin this connection to its assigned conversations after a
        // refresh or reconnect; Socket.IO does not replay missed messages.
        for (const conversation of outcome.assigned ?? []) {
          socket.join(liveChatRoom(conversation.id));
          announceConversationPresence(actor.tenantId, conversation);
        }
        ack?.({
          ok: true,
          waiting: outcome.waiting ?? [],
          assigned: outcome.assigned ?? [],
          history: outcome.history ?? [],
        });
      } catch (error) {
        logError("livechat", error);
        ack?.(errorResult());
      }
    });

    socket.on("livechat:delivered", async (payload, ack) => {
      try {
        const limit = checkLimit("livechat:delivered");
        if (!limit.allowed) {
          ack?.(rateLimitedResult(limit));
          return;
        }
        if (!isAvailable()) {
          ack?.(errorResult("unavailable"));
          return;
        }
        const parsed = liveChatReceiptSchema.safeParse(payload);
        if (!parsed.success) {
          ack?.(errorResult("invalid_payload"));
          return;
        }
        const actor = actorOf(socket);
        if (!actor) {
          ack?.(errorResult("forbidden"));
          return;
        }

        const outcome = await markLiveChatReceipts(
          actor,
          parsed.data.conversationId,
          parsed.data.messageIds,
          "DELIVERED",
        );
        if (!outcome.ok) {
          ack?.(errorResult(outcome.error));
          return;
        }

        io.to(liveChatRoom(parsed.data.conversationId)).emit("livechat:receipt", {
          conversationId: parsed.data.conversationId,
          messageIds: outcome.messageIds ?? [],
          status: "DELIVERED",
          at: new Date().toISOString(),
        });
        ack?.({ ok: true });
      } catch (error) {
        logError("livechat:delivered", error);
        ack?.(errorResult());
      }
    });

    socket.on("livechat:read", async (payload, ack) => {
      try {
        const limit = checkLimit("livechat:read");
        if (!limit.allowed) {
          ack?.(rateLimitedResult(limit));
          return;
        }
        if (!isAvailable()) {
          ack?.(errorResult("unavailable"));
          return;
        }
        const parsed = liveChatReceiptSchema.safeParse(payload);
        if (!parsed.success) {
          ack?.(errorResult("invalid_payload"));
          return;
        }
        const actor = actorOf(socket);
        if (!actor) {
          ack?.(errorResult("forbidden"));
          return;
        }

        const outcome = await markLiveChatReceipts(
          actor,
          parsed.data.conversationId,
          parsed.data.messageIds,
          "READ",
        );
        if (!outcome.ok) {
          ack?.(errorResult(outcome.error));
          return;
        }

        io.to(liveChatRoom(parsed.data.conversationId)).emit("livechat:receipt", {
          conversationId: parsed.data.conversationId,
          messageIds: outcome.messageIds ?? [],
          status: "READ",
          at: new Date().toISOString(),
        });
        ack?.({ ok: true });
      } catch (error) {
        logError("livechat:read", error);
        ack?.(errorResult());
      }
    });

    socket.on("livechat:typing", async (payload) => {
      try {
        const limit = checkLimit("livechat:typing");
        if (!limit.allowed || !isAvailable()) return;
        const parsed = liveChatTypingSchema.safeParse(payload);
        if (!parsed.success) return;
        const actor = actorOf(socket);
        if (!actor || (actor.role !== "CUSTOMER" && actor.role !== "AGENT")) return;

        const access = await findLiveChatForParticipant(
          actor,
          parsed.data.conversationId,
        );
        if (!access.ok) return;

        const role = actor.role === "CUSTOMER" ? "CUSTOMER" : "AGENT";
        if (parsed.data.isTyping) {
          startTyping(socket.id, parsed.data.conversationId, actor.userId, role);
          socket.to(liveChatRoom(parsed.data.conversationId)).emit("livechat:typing:update", {
            conversationId: parsed.data.conversationId,
            userId: actor.userId,
            role,
            isTyping: true,
          });
        } else {
          stopTyping(parsed.data.conversationId, actor.userId, role);
        }
      } catch (error) {
        logError("livechat:typing", error);
      }
    });

    socket.on("livechat:reaction", async (payload, ack) => {
      try {
        const limit = checkLimit("livechat:reaction");
        if (!limit.allowed) {
          ack?.(rateLimitedResult(limit));
          return;
        }
        if (!isAvailable()) {
          ack?.(errorResult("unavailable"));
          return;
        }
        const parsed = liveChatReactionSchema.safeParse(payload);
        if (!parsed.success) {
          ack?.(errorResult("invalid_payload"));
          return;
        }
        const actor = actorOf(socket);
        if (!actor) {
          ack?.(errorResult("forbidden"));
          return;
        }

        const outcome = await toggleLiveChatReaction(
          actor,
          parsed.data.messageId,
          parsed.data.emoji,
        );
        if (!outcome.ok) {
          ack?.(errorResult(outcome.error));
          return;
        }

        if (outcome.conversationId !== undefined && outcome.messageId !== undefined) {
          io.to(liveChatRoom(outcome.conversationId)).emit("livechat:reaction:update", {
            conversationId: outcome.conversationId,
            messageId: outcome.messageId,
            reactions: outcome.reactions ?? [],
          });
        }
        ack?.({
          ok: true,
          ...(outcome.conversationId === undefined
            ? {}
            : { conversationId: outcome.conversationId }),
          ...(outcome.messageId === undefined ? {} : { messageId: outcome.messageId }),
          ...(outcome.reactions === undefined ? {} : { reactions: outcome.reactions }),
        });
      } catch (error) {
        logError("livechat:reaction", error);
        ack?.(errorResult());
      }
    });

    socket.on("livechat:search", async (payload, ack) => {
      try {
        const limit = checkLimit("livechat:search");
        if (!limit.allowed) {
          ack?.(rateLimitedResult(limit));
          return;
        }
        if (!isAvailable()) {
          ack?.(errorResult("unavailable"));
          return;
        }
        const parsed = liveChatSearchSchema.safeParse(payload);
        if (!parsed.success) {
          ack?.(errorResult("invalid_payload"));
          return;
        }
        const actor = actorOf(socket);
        if (!actor) {
          ack?.(errorResult("forbidden"));
          return;
        }

        const outcome = await searchLiveChatMessages(
          actor,
          parsed.data.conversationId,
          parsed.data.query,
          parsed.data.page ?? 1,
          parsed.data.limit ?? 20,
        );
        if (!outcome.ok) {
          ack?.(errorResult(outcome.error));
          return;
        }
        ack?.(outcome);
      } catch (error) {
        logError("livechat:search", error);
        ack?.(errorResult());
      }
    });
  });

  // Used by tests and graceful shutdown to drop pending recovery timers.
  return () => {
    disposed = true;
    for (const timer of requeueTimers.values()) clearTimeout(timer);
    requeueTimers.clear();
  };
}
