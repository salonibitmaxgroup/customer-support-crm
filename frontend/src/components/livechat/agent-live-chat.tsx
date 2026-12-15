"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Inbox,
  MessageSquare,
  Search,
  SendHorizontal,
  X,
} from "lucide-react";
import type {
  LiveChatConversationSnapshot,
  LiveChatConversationSummary,
  LiveChatIncomingPayload,
  LiveChatMessageResponse,
} from "@crm/contracts";
import { useSocketEvent } from "@/hooks/use-socket";
import { useSocketContext } from "../socket-provider";
import { describeLiveChatError } from "../../lib/livechat-ack";
import { LiveChatOutbox } from "../../lib/livechat-outbox";
import { LiveChatMessages } from "./live-chat-messages";

const appendUnique = (
  current: LiveChatMessageResponse[],
  message: LiveChatMessageResponse,
): LiveChatMessageResponse[] =>
  current.some((item) => item.id === message.id) ? current : [...current, message];

const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "C";

const TIME_FORMATTER = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
});

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

const listTime = (iso?: string): string => {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  return sameDay ? TIME_FORMATTER.format(date) : SHORT_DATE_FORMATTER.format(date);
};

const statusLabel = (status: LiveChatConversationSummary["status"]): string =>
  status === "WAITING" ? "Waiting" : status === "ASSIGNED" ? "Active" : "Ended";

const statusBadge = (status: LiveChatConversationSummary["status"]): string =>
  status === "WAITING" ? "badge--amber" : status === "ASSIGNED" ? "badge--green" : "badge--grey";

type InboxFilter = "waiting" | "active" | "closed";

/** Agent inbox: incoming popup, filtered conversation list, accept and active chat. */
export function AgentLiveChat({ agentId }: { agentId: string }) {
  const { socket, status } = useSocketContext();
  const [waiting, setWaiting] = useState<LiveChatConversationSummary[]>([]);
  const [assigned, setAssigned] = useState<LiveChatConversationSummary[]>([]);
  const [history, setHistory] = useState<LiveChatConversationSummary[]>([]);
  const [popup, setPopup] = useState<LiveChatIncomingPayload | null>(null);
  const [active, setActive] = useState<LiveChatConversationSnapshot | null>(null);
  const [messages, setMessages] = useState<LiveChatMessageResponse[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [pending, setPending] = useState<"send" | "end" | null>(null);
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const [typingCustomer, setTypingCustomer] = useState(false);
  const [customerOnline, setCustomerOnline] = useState<boolean | null>(null);
  const [customerLastSeen, setCustomerLastSeen] = useState<string | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSent = useRef(0);
  const [panelOpen, setPanelOpen] = useState(false);
  const [filter, setFilter] = useState<InboxFilter>("waiting");
  const [search, setSearch] = useState("");
  const activeId = useRef<string | null>(null);
  const outbox = useRef(new LiveChatOutbox());
  const connected = status === "connected";

  const upsertWaiting = (conversation: LiveChatConversationSummary) => {
    setWaiting((current) =>
      current.some((item) => item.id === conversation.id)
        ? current.map((item) => (item.id === conversation.id ? conversation : item))
        : [conversation, ...current],
    );
  };

  const removeConversation = (id: string) => {
    setWaiting((current) => current.filter((item) => item.id !== id));
    setAssigned((current) => current.filter((item) => item.id !== id));
  };

  const applyActive = useCallback((conversation: LiveChatConversationSnapshot) => {
    activeId.current = conversation.id;
    setActive(conversation);
    setMessages(conversation.messages);
    setPanelOpen(true);
    setConfirmingEnd(false);
    // Keep the assigned list correct in every tab of this agent.
    setAssigned((current) =>
      current.some((item) => item.id === conversation.id)
        ? current.map((item) => (item.id === conversation.id ? conversation : item))
        : [conversation, ...current],
    );
  }, []);

  const openConversation = useCallback(
    (id: string) => {
      if (!socket) return;
      socket.emit("livechat:open", { conversationId: id }, (result) => {
        if (result.ok && result.conversation) {
          applyActive(result.conversation);
          return;
        }
        if (!result.ok) setError(describeLiveChatError(result.error, result.retryAfterMs));
      });
    },
    [socket, applyActive],
  );

  // Restore the queue and this agent's assigned chats after refresh/reconnect.
  const sync = useCallback(() => {
    if (status !== "connected" || !socket) return;
    socket.emit("livechat:sync", (result) => {
      if (!result.ok) {
        setError(describeLiveChatError(result.error, result.retryAfterMs));
        return;
      }
      setError(null);
      setWaiting(result.waiting ?? []);
      setAssigned(result.assigned ?? []);
      setHistory(result.history ?? []);
      // Keep the conversation already on screen; otherwise open the first one.
      const target =
        result.assigned?.find((item) => item.id === activeId.current) ??
        result.assigned?.[0];
      if (target) openConversation(target.id);
    });
  }, [status, socket, openConversation]);

  useEffect(() => {
    sync();
  }, [sync]);

  // An open, visible conversation marks customer messages read.
  useEffect(() => {
    if (!socket || !panelOpen || activeId.current === null) return;
    const unread = messages
      .filter((message) => message.senderRole === "CUSTOMER" && message.readAt === undefined)
      .map((message) => message.id);
    if (unread.length > 0) {
      socket.emit("livechat:read", {
        conversationId: activeId.current,
        messageIds: unread,
      });
    }
  }, [messages, panelOpen, socket]);

  useSocketEvent("livechat:incoming", (payload) => {
    upsertWaiting(payload.conversation);
    setPopup(payload);
    setPanelOpen(true);
    setFilter("waiting");
  });

  useSocketEvent("livechat:assigned", (payload) => {
    removeConversation(payload.conversationId);
    setPopup((current) =>
      current?.conversation.id === payload.conversationId ? null : current,
    );
    if (payload.assignedAgentId === agentId) {
      if (activeId.current !== payload.conversationId) openConversation(payload.conversationId);
    } else {
      if (activeId.current === payload.conversationId) closeActive();
      setPanelOpen(true);
      setNotice(payload.assignedAgentName + " accepted this chat.");
    }
  });

  useSocketEvent("livechat:message:new", (payload) => {
    // Keep the inbox preview current even when the chat is not open.
    setAssigned((current) =>
      current.map((item) =>
        item.id === payload.conversationId
          ? {
              ...item,
              lastMessage: {
                message: payload.message.message,
                senderRole: payload.message.senderRole,
                createdAt: payload.message.createdAt,
              },
            }
          : item,
      ),
    );
    if (activeId.current !== payload.conversationId) return;
    setMessages((current) => appendUnique(current, payload.message));

    // Receipts are acknowledgements from the recipient, never assumptions.
    if (socket && payload.message.senderRole === "CUSTOMER") {
      socket.emit("livechat:delivered", {
        conversationId: payload.conversationId,
        messageIds: [payload.message.id],
      });
      if (panelOpen && document.visibilityState === "visible") {
        socket.emit("livechat:read", {
          conversationId: payload.conversationId,
          messageIds: [payload.message.id],
        });
      }
    }
  });

  useSocketEvent("livechat:ended", (payload) => {
    const closed =
      active?.id === payload.conversationId
        ? active
        : (assigned.find((item) => item.id === payload.conversationId) ??
          waiting.find((item) => item.id === payload.conversationId));
    if (closed) {
      setHistory((current) => [
        { ...closed, status: "ENDED" as const, endedAt: payload.timestamp },
        ...current.filter((item) => item.id !== payload.conversationId),
      ]);
    }
    removeConversation(payload.conversationId);
    setPopup((current) =>
      current?.conversation.id === payload.conversationId ? null : current,
    );
    if (activeId.current === payload.conversationId) {
      outbox.current = new LiveChatOutbox();
      setTypingCustomer(false);
      setConfirmingEnd(false);
      setActive((current) =>
        current === null
          ? current
          : { ...current, status: "ENDED", endedAt: payload.timestamp },
      );
    }
  });

  useSocketEvent("livechat:receipt", (payload) => {
    if (activeId.current !== payload.conversationId) return;
    setMessages((current) =>
      current.map((message) => {
        if (!payload.messageIds.includes(message.id)) return message;
        if (payload.status === "READ") {
          return { ...message, readAt: payload.at, deliveredAt: message.deliveredAt ?? payload.at };
        }
        return { ...message, deliveredAt: message.deliveredAt ?? payload.at };
      }),
    );
  });

  useSocketEvent("livechat:typing:update", (payload) => {
    if (activeId.current !== payload.conversationId) return;
    if (payload.role !== "CUSTOMER") return;
    setTypingCustomer(payload.isTyping);
  });

  useSocketEvent("livechat:presence", (payload) => {
    if (activeId.current !== payload.conversationId) return;
    if (payload.role !== "CUSTOMER") return;
    setCustomerOnline(payload.online);
    setCustomerLastSeen(payload.lastSeenAt ?? null);
  });

  const accept = (id: string) => {
    if (!socket || !connected || acceptingId !== null) return;
    setAcceptingId(id);
    socket.emit("livechat:accept", { conversationId: id }, (result) => {
      setAcceptingId(null);

      if (result.ok) {
        removeConversation(id);
        setPopup((current) => (current?.conversation.id === id ? null : current));
        setNotice(null);
        const conversation = result.conversation;
        if (conversation) {
          applyActive(conversation);
        } else {
          // The assignment is authoritative even when the transcript could
          // not be loaded: fetch it separately instead of showing a failure.
          openConversation(id);
        }
        return;
      }

      if (result.error === "rate_limited") {
        // Keep the chat in the queue; the agent may retry shortly.
        setNotice(describeLiveChatError(result.error, result.retryAfterMs));
        return;
      }

      removeConversation(id);
      setPopup((current) => (current?.conversation.id === id ? null : current));
      setNotice(
        result.assignedAgentName
          ? "Already accepted by " + result.assignedAgentName + "."
          : describeLiveChatError(result.error),
      );
    });
  };

  const emitTyping = (isTyping: boolean) => {
    if (!socket || activeId.current === null) return;
    socket.emit("livechat:typing", { conversationId: activeId.current, isTyping });
  };

  // Throttle typing events; the server also expires them after inactivity.
  const changeDraft = (value: string) => {
    setDraft(value);
    if (active?.status !== "ASSIGNED") return;

    const now = Date.now();
    if (value.trim().length > 0 && now - lastTypingSent.current > 1500) {
      lastTypingSent.current = now;
      emitTyping(true);
    }
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => emitTyping(false), 2500);
  };

  const send = () => {
    const id = activeId.current;
    const text = draft.trim();
    if (!socket || !connected || !id || text.length === 0 || pending !== null) return;
    // One id per logical message: a retry after a lost ack reuses it.
    const { clientMessageId } = outbox.current.prepare(text);
    setPending("send");
    socket.emit(
      "livechat:message",
      { conversationId: id, message: text, clientMessageId },
      (result) => {
        setPending(null);
        const message = result.message;
        if (!result.ok || !message) {
          setError(describeLiveChatError(result.error, result.retryAfterMs));
          return;
        }
        outbox.current.acknowledge(clientMessageId);
        if (typingTimer.current) clearTimeout(typingTimer.current);
        emitTyping(false);
        setDraft("");
        setMessages((current) => appendUnique(current, message));
      },
    );
  };

  const end = () => {
    const id = activeId.current;
    if (!socket || !connected || !id || pending !== null) return;
    setPending("end");
    socket.emit("livechat:end", { conversationId: id }, (result) => {
      setPending(null);
      if (!result.ok) {
        setError(describeLiveChatError(result.error, result.retryAfterMs));
        return;
      }
      outbox.current = new LiveChatOutbox();
      if (typingTimer.current) clearTimeout(typingTimer.current);
      emitTyping(false);
      setConfirmingEnd(false);
      setActive((current) =>
        current === null
          ? current
          : { ...current, status: "ENDED", endedAt: new Date().toISOString() },
      );
      if (active) {
        setHistory((current) => [
          { ...active, status: "ENDED" as const, endedAt: new Date().toISOString() },
          ...current.filter((item) => item.id !== id),
        ]);
      }
    });
  };

  const closeActive = () => {
    activeId.current = null;
    outbox.current = new LiveChatOutbox();
    setActive(null);
    setMessages([]);
    setDraft("");
    setError(null);
    setConfirmingEnd(false);
  };

  const canSend =
    connected &&
    active?.status === "ASSIGNED" &&
    draft.trim().length > 0 &&
    pending === null;

  const queueCount = waiting.length + assigned.length;
  const popupMessage = popup?.initialMessage ?? popup?.conversation.lastMessage?.message;
  const query = search.trim().toLowerCase();
  const source =
    filter === "waiting" ? waiting : filter === "active" ? assigned : history;
  const visible = source.filter(
    (conversation) =>
      query.length === 0 ||
      conversation.customer.name.toLowerCase().includes(query) ||
      (conversation.lastMessage?.message ?? "").toLowerCase().includes(query),
  );

  return (
    <div className="livechat-stack livechat-stack--agent">
      {popup ? (
        <div className="livechat-popup" role="alertdialog" aria-label="Incoming live chat">
          <div className="livechat-popup-head">
            <span className="livechat-avatar livechat-avatar--sm" aria-hidden="true">
              {initialsOf(popup.conversation.customer.name)}
            </span>
            <strong>New live chat</strong>
            <button
              type="button"
              className="livechat-close"
              onClick={() => setPopup(null)}
              aria-label="Dismiss incoming chat"
            >
              <X size={15} />
            </button>
          </div>
          <p className="livechat-popup-customer">
            {popup.conversation.customer.name}
            {popup.customerEmail ? " · " + popup.customerEmail : ""}
          </p>
          {popupMessage ? <p className="livechat-popup-message">{popupMessage}</p> : null}
          <div className="livechat-popup-actions">
            <button
              className="livechat-primary"
              type="button"
              onClick={() => accept(popup.conversation.id)}
              disabled={acceptingId !== null || !connected}
            >
              {acceptingId === popup.conversation.id ? "Accepting…" : "Accept chat"}
            </button>
            <button
              className="livechat-ghost"
              type="button"
              onClick={() => setPopup(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      {panelOpen ? (
        <section className="livechat-panel livechat-panel--agent" aria-label="Live chat inbox">
          <header className="livechat-header">
            <span className="livechat-avatar" aria-hidden="true">
              <MessageSquare size={15} />
            </span>
            <div className="livechat-header-main">
              <strong className="livechat-title">Live support</strong>
              <span className="livechat-subtitle">
                <span
                  className={
                    connected
                      ? "livechat-status-dot"
                      : "livechat-status-dot livechat-status-dot--offline"
                  }
                  aria-hidden="true"
                />
                {!connected
                  ? status === "connecting"
                    ? "Connecting…"
                    : "Reconnecting…"
                  : queueCount === 0
                    ? "No open chats"
                    : waiting.length + " waiting · " + assigned.length + " active"}
              </span>
            </div>
            <button
              type="button"
              className="livechat-close"
              onClick={() => setPanelOpen(false)}
              aria-label="Close live chat inbox"
            >
              <X size={16} />
            </button>
          </header>

          <div className="livechat-body">
            {!connected ? (
              <p className="livechat-banner livechat-banner--offline" role="status">
                {status === "connecting"
                  ? "Connecting to live chat…"
                  : "You are offline. The inbox reconnects automatically."}
              </p>
            ) : null}

            {notice ? (
              <div className="livechat-notice" role="status">
                <span>{notice}</span>
                <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
                  <X size={13} />
                </button>
              </div>
            ) : null}

            {error ? (
              <div className="livechat-banner livechat-banner--offline" role="alert">
                <span>{error}</span>
                <button className="livechat-ghost" type="button" onClick={sync}>
                  Retry
                </button>
              </div>
            ) : null}

            {active ? (
              <div className="livechat-active">
                <div className="livechat-agent-bar">
                  <button
                    type="button"
                    className="livechat-icon-btn"
                    onClick={closeActive}
                    aria-label="Back to inbox"
                  >
                    <ArrowLeft size={15} />
                  </button>
                  <div className="livechat-identity">
                    <span className="livechat-avatar" aria-hidden="true">
                      {initialsOf(active.customer.name)}
                    </span>
                    <div className="livechat-identity-main">
                      <strong>{active.customer.name}</strong>
                      <span>
                        {active.status === "ENDED"
                          ? "Conversation ended"
                          : "Live conversation"}
                      </span>
                    </div>
                  </div>
                  <span className={"badge " + statusBadge(active.status)}>
                    {statusLabel(active.status)}
                  </span>
                </div>

                {active.status === "ASSIGNED" ? (
                  <p className="livechat-presence">
                    <span
                      className={
                        "livechat-status-dot" +
                        (customerOnline === false ? " livechat-status-dot--offline" : "")
                      }
                      aria-hidden="true"
                    />
                    {customerOnline === false
                      ? "Customer offline" +
                        (customerLastSeen
                          ? " · last seen " +
                            new Date(customerLastSeen).toLocaleTimeString()
                          : "")
                      : "Customer online"}
                  </p>
                ) : null}

                <LiveChatMessages messages={messages} viewerRole="AGENT" />

                {typingCustomer ? (
                  <div className="livechat-typing" aria-live="polite">
                    <span className="livechat-typing-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                    <span>{active.customer.name} is typing…</span>
                  </div>
                ) : null}

                {active.status === "ENDED" ? (
                  <button className="livechat-ghost" type="button" onClick={closeActive}>
                    Back to inbox
                  </button>
                ) : (
                  <>
                    <div className="livechat-composer">
                      <textarea
                        className="livechat-input livechat-input--compact"
                        value={draft}
                        onChange={(event) => changeDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && !event.shiftKey) {
                            event.preventDefault();
                            if (canSend) send();
                          }
                        }}
                        placeholder="Reply to the customer…"
                        rows={1}
                        maxLength={5000}
                        disabled={!connected || pending !== null}
                      />
                      <button
                        className="livechat-send"
                        type="button"
                        onClick={send}
                        disabled={!canSend}
                        aria-label="Send message"
                      >
                        <SendHorizontal size={16} />
                      </button>
                    </div>

                    {confirmingEnd ? (
                      <div
                        className="livechat-confirm"
                        role="alertdialog"
                        aria-label="Close chat confirmation"
                      >
                        <span>Close this chat?</span>
                        <div className="livechat-confirm-actions">
                          <button
                            className="livechat-primary"
                            type="button"
                            onClick={end}
                            disabled={pending !== null}
                          >
                            {pending === "end" ? "Ending…" : "Close Chat"}
                          </button>
                          <button
                            className="livechat-ghost"
                            type="button"
                            onClick={() => setConfirmingEnd(false)}
                            disabled={pending !== null}
                          >
                            Keep chatting
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        className="livechat-ghost livechat-ghost--danger"
                        type="button"
                        onClick={() => setConfirmingEnd(true)}
                        disabled={pending !== null || !connected}
                      >
                        Close Chat
                      </button>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="livechat-inbox">
                <div className="livechat-inbox-tools">
                  <div className="livechat-tabs" role="tablist" aria-label="Conversation filter">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={filter === "waiting"}
                      className={
                        "livechat-tab" + (filter === "waiting" ? " livechat-tab--active" : "")
                      }
                      onClick={() => setFilter("waiting")}
                    >
                      Waiting
                      {waiting.length > 0 ? (
                        <span className="livechat-tab-count">{waiting.length}</span>
                      ) : null}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={filter === "active"}
                      className={
                        "livechat-tab" + (filter === "active" ? " livechat-tab--active" : "")
                      }
                      onClick={() => setFilter("active")}
                    >
                      Active
                      {assigned.length > 0 ? (
                        <span className="livechat-tab-count">{assigned.length}</span>
                      ) : null}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={filter === "closed"}
                      className={
                        "livechat-tab" + (filter === "closed" ? " livechat-tab--active" : "")
                      }
                      onClick={() => setFilter("closed")}
                    >
                      Closed
                      {history.length > 0 ? (
                        <span className="livechat-tab-count">{history.length}</span>
                      ) : null}
                    </button>
                  </div>
                  <label className="livechat-search">
                    <Search size={14} aria-hidden="true" />
                    <input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Search conversations"
                      aria-label="Search conversations"
                    />
                  </label>
                </div>

                {visible.length === 0 ? (
                  <div className="livechat-queue-empty">
                    <Inbox size={20} aria-hidden="true" />
                    <span>
                      {query.length > 0
                        ? "No conversations match your search."
                        : filter === "waiting"
                          ? "No customers waiting right now."
                          : filter === "active"
                            ? "No active conversations. Accept a waiting chat to start."
                            : "No closed conversations yet."}
                    </span>
                  </div>
                ) : (
                  <ul className="livechat-conversations">
                    {visible.map((conversation) => {
                      const isWaiting = conversation.status === "WAITING";
                      return (
                        <li
                          className={
                            "livechat-conversation" +
                            (isWaiting ? " livechat-conversation--waiting" : "")
                          }
                          key={conversation.id}
                        >
                          <span className="livechat-avatar livechat-avatar--sm" aria-hidden="true">
                            {initialsOf(conversation.customer.name)}
                          </span>
                          <div className="livechat-conversation-main">
                            <div className="livechat-conversation-top">
                              <strong>{conversation.customer.name}</strong>
                              <span className="livechat-conversation-time">
                                {listTime(conversation.lastMessage?.createdAt)}
                              </span>
                            </div>
                            <p className="livechat-conversation-message">
                              {conversation.lastMessage?.message ??
                                (isWaiting ? "Waiting for an agent" : "No messages yet")}
                            </p>
                          </div>
                          <div className="livechat-conversation-actions">
                            {isWaiting ? (
                              <button
                                className="livechat-primary"
                                type="button"
                                onClick={() => accept(conversation.id)}
                                disabled={!connected || acceptingId !== null}
                              >
                                {acceptingId === conversation.id ? "Accepting…" : "Accept"}
                              </button>
                            ) : (
                              <button
                                className="livechat-ghost"
                                type="button"
                                onClick={() => openConversation(conversation.id)}
                              >
                                Open
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
        </section>
      ) : null}

      {!panelOpen && !popup ? (
        <button
          type="button"
          className="livechat-launcher"
          onClick={() => setPanelOpen(true)}
        >
          <span className="livechat-launcher-icon" aria-hidden="true">
            <MessageSquare size={18} />
          </span>
          Live support
          {waiting.length > 0 ? (
            <span className="livechat-badge" aria-label={waiting.length + " waiting chats"}>
              {waiting.length > 9 ? "9+" : waiting.length}
            </span>
          ) : null}
        </button>
      ) : null}
    </div>
  );
}
