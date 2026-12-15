"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { Headset, MessageCircle, SendHorizontal, X } from "lucide-react";
import type { LiveChatConversationSnapshot, LiveChatMessageResponse } from "@crm/contracts";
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
    .join("") || "S";

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Floating live-chat entry point for the customer interface. */
export function CustomerLiveChat() {
  const { socket, status } = useSocketContext();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [conversation, setConversation] = useState<LiveChatConversationSnapshot | null>(null);
  const [messages, setMessages] = useState<LiveChatMessageResponse[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"start" | "send" | "end" | null>(null);
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const [typingAgent, setTypingAgent] = useState(false);
  const [agentOnline, setAgentOnline] = useState<boolean | null>(null);
  const [agentLastSeen, setAgentLastSeen] = useState<string | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSent = useRef(0);
  const conversationId = useRef<string | null>(null);
  const dismissedEndedId = useRef<string | null>(null);
  const outbox = useRef(new LiveChatOutbox());
  const panelRef = useRef<HTMLElement | null>(null);
  const openRef = useRef(open);
  const connected = status === "connected";

  useEffect(() => {
    openRef.current = open;
    if (open) setUnread(0);
  }, [open]);

  const applyConversation = useCallback((next: LiveChatConversationSnapshot) => {
    conversationId.current = next.id;
    if (next.status !== "ENDED") dismissedEndedId.current = null;
    setConversation(next);
    setMessages(next.messages);
    setError(null);
  }, []);

  const clearConversation = useCallback(() => {
    if (conversationId.current !== null) dismissedEndedId.current = conversationId.current;
    conversationId.current = null;
    outbox.current = new LiveChatOutbox();
    setConversation(null);
    setMessages([]);
    setDraft("");
    setError(null);
    setConfirmingEnd(false);
  }, []);

  // Restore an active conversation after refresh or reconnect. An empty
  // request never creates a conversation, and a restore never discards a
  // first message the customer is still typing.
  const restore = useCallback(() => {
    if (status !== "connected" || !socket) return;
    socket.emit("livechat:request", {}, (result) => {
      if (!result.ok) {
        setError(describeLiveChatError(result.error, result.retryAfterMs));
        return;
      }
      setError(null);
      if (result.conversation) {
        // Do not bring the closed card back after the customer chose to
        // start over, but do restore it after a real page refresh.
        if (
          result.conversation.status === "ENDED" &&
          dismissedEndedId.current === result.conversation.id
        ) {
          return;
        }
        applyConversation(result.conversation);
      } else {
        conversationId.current = null;
        setConversation(null);
        setMessages([]);
      }
    });
  }, [status, socket, applyConversation]);

  useEffect(() => {
    restore();
  }, [restore]);

  // Opening or viewing the panel marks incoming messages read.
  useEffect(() => {
    if (!open || !socket || conversationId.current === null) return;
    const unread = messages
      .filter((message) => message.senderRole === "AGENT" && message.readAt === undefined)
      .map((message) => message.id);
    if (unread.length > 0) {
      socket.emit("livechat:read", {
        conversationId: conversationId.current,
        messageIds: unread,
      });
    }
  }, [open, messages, socket]);

  useEffect(() => {
    const node = panelRef.current;
    if (!open || !node || prefersReducedMotion()) return;
    gsap.fromTo(
      node,
      { opacity: 0, y: 14, scale: 0.985 },
      { opacity: 1, y: 0, scale: 1, duration: 0.22, ease: "power2.out" },
    );
  }, [open]);

  const openPanel = () => {
    setUnread(0);
    setOpen(true);
  };

  const closePanel = () => {
    const node = panelRef.current;
    if (!node || prefersReducedMotion()) {
      setOpen(false);
      return;
    }
    gsap.to(node, {
      opacity: 0,
      y: 10,
      scale: 0.985,
      duration: 0.15,
      ease: "power2.in",
      onComplete: () => setOpen(false),
    });
  };

  useSocketEvent("livechat:assigned", (payload) => {
    if (conversationId.current !== payload.conversationId) return;
    setConversation((current) =>
      current === null || current.id !== payload.conversationId
        ? current
        : {
            ...current,
            status: "ASSIGNED",
            assignedAgent: { id: payload.assignedAgentId, name: payload.assignedAgentName },
          },
    );
  });

  useSocketEvent("livechat:message:new", (payload) => {
    if (conversationId.current !== payload.conversationId) return;
    setMessages((current) => appendUnique(current, payload.message));
    if (!openRef.current) setUnread((count) => count + 1);

    // Receipts are acknowledgements from the recipient, never assumptions.
    if (socket && payload.message.senderRole === "AGENT") {
      socket.emit("livechat:delivered", {
        conversationId: payload.conversationId,
        messageIds: [payload.message.id],
      });
      if (openRef.current && document.visibilityState === "visible") {
        socket.emit("livechat:read", {
          conversationId: payload.conversationId,
          messageIds: [payload.message.id],
        });
      }
    }
  });

  useSocketEvent("livechat:ended", (payload) => {
    if (conversationId.current !== payload.conversationId) return;
    outbox.current = new LiveChatOutbox();
    setConfirmingEnd(false);
    setConversation((current) =>
      current === null || current.id !== payload.conversationId
        ? current
        : { ...current, status: "ENDED", endedAt: payload.timestamp },
    );
  });

  // The assigned agent disconnected for good: back to the waiting queue.
  useSocketEvent("livechat:requeued", (payload) => {
    if (conversationId.current !== payload.conversationId) return;
    setTypingAgent(false);
    setAgentOnline(null);
    setConversation((current) => {
      if (current === null || current.id !== payload.conversationId) return current;
      const next = { ...current, status: "WAITING" as const };
      delete next.assignedAgent;
      return next;
    });
  });

  useSocketEvent("livechat:receipt", (payload) => {
    if (conversationId.current !== payload.conversationId) return;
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
    if (conversationId.current !== payload.conversationId) return;
    if (payload.role !== "AGENT") return;
    setTypingAgent(payload.isTyping);
  });

  useSocketEvent("livechat:presence", (payload) => {
    if (conversationId.current !== payload.conversationId) return;
    if (payload.role !== "AGENT") return;
    setAgentOnline(payload.online);
    setAgentLastSeen(payload.lastSeenAt ?? null);
  });

  const emitTyping = (isTyping: boolean) => {
    if (!socket || conversationId.current === null) return;
    socket.emit("livechat:typing", { conversationId: conversationId.current, isTyping });
  };

  // Throttle typing events; the server also expires them after inactivity.
  const changeDraft = (value: string) => {
    setDraft(value);
    if (conversation?.status !== "ASSIGNED") return;

    const now = Date.now();
    if (value.trim().length > 0 && now - lastTypingSent.current > 1500) {
      lastTypingSent.current = now;
      emitTyping(true);
    }
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => emitTyping(false), 2500);
  };

  const start = () => {
    const text = draft.trim();
    if (!socket || !connected || text.length === 0 || pending !== null) return;
    setPending("start");
    setError(null);
    socket.emit("livechat:request", { message: text }, (result) => {
      setPending(null);
      if (!result.ok || !result.conversation) {
        setError(describeLiveChatError(result.error, result.retryAfterMs));
        return;
      }
      setDraft("");
      applyConversation(result.conversation);
    });
  };

  const send = () => {
    const text = draft.trim();
    const id = conversationId.current;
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
    const id = conversationId.current;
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
      setConversation((current) =>
        current === null
          ? current
          : { ...current, status: "ENDED", endedAt: new Date().toISOString() },
      );
    });
  };

  // One retry button for connection, start and send failures. A failed send
  // keeps its outbox id, so retrying is idempotent.
  const retry = () => {
    setError(null);
    if (conversationId.current === null) {
      if (draft.trim().length > 0) start();
      else restore();
      return;
    }
    if (conversation?.status !== "ENDED" && draft.trim().length > 0) send();
    else restore();
  };

  const waiting = conversation?.status === "WAITING";
  const assigned = conversation?.status === "ASSIGNED";
  const ended = conversation?.status === "ENDED";
  const agent = conversation?.assignedAgent;
  const canSend =
    connected && conversation !== null && !ended && draft.trim().length > 0 && pending === null;

  const headerName = assigned && agent ? agent.name : waiting ? "Support queue" : ended ? "Chat ended" : "Live support";
  const headerStatus = !connected
    ? status === "connecting"
      ? "Connecting…"
      : "Reconnecting…"
    : waiting
      ? "Finding an available agent…"
      : assigned && agent
        ? agentOnline === false
          ? "Agent offline" +
            (agentLastSeen
              ? " · last seen " + new Date(agentLastSeen).toLocaleTimeString()
              : "")
          : "In conversation with " + agent.name
        : ended
          ? "This conversation is closed"
          : "We usually reply in a few minutes";

  return (
    <div className="livechat-stack">
      {open ? (
        <section
          ref={panelRef}
          className="livechat-panel"
          aria-label="Live chat"
        >
          <header className="livechat-header">
            <span
              className={
                "livechat-avatar" +
                (waiting ? " livechat-avatar--waiting" : ended ? " livechat-avatar--muted" : "")
              }
              aria-hidden="true"
            >
              {assigned && agent ? initialsOf(agent.name) : <Headset size={16} />}
            </span>
            <div className="livechat-header-main">
              <strong className="livechat-title">{headerName}</strong>
              <span className="livechat-subtitle">
                <span
                  className={
                    !connected
                      ? "livechat-status-dot livechat-status-dot--offline"
                      : waiting
                        ? "livechat-status-dot livechat-status-dot--waiting"
                        : assigned && agentOnline === false
                          ? "livechat-status-dot livechat-status-dot--offline"
                          : "livechat-status-dot"
                  }
                  aria-hidden="true"
                />
                {headerStatus}
              </span>
            </div>
            <button
              type="button"
              className="livechat-close"
              onClick={closePanel}
              aria-label="Close live chat"
            >
              <X size={16} />
            </button>
          </header>

          <div className="livechat-body">
            {!connected ? (
              <p className="livechat-banner livechat-banner--offline" role="status">
                {status === "connecting"
                  ? "Connecting to live chat…"
                  : "You are offline. Live chat reconnects automatically."}
              </p>
            ) : null}

            {conversation === null ? (
              <div className="livechat-welcome">
                <span className="livechat-welcome-icon" aria-hidden="true">
                  <MessageCircle size={20} />
                </span>
                <h2 className="livechat-welcome-title">Hi there</h2>
                <p className="livechat-welcome-copy">
                  Need a hand? Send a message and a support agent will join you. No ticket
                  needed.
                </p>
                <textarea
                  className="livechat-input"
                  value={draft}
                  onChange={(event) => changeDraft(event.target.value)}
                  placeholder="Tell us what you need help with…"
                  rows={3}
                  maxLength={5000}
                  disabled={!connected}
                />
                <button
                  className="livechat-primary"
                  type="button"
                  onClick={start}
                  disabled={!connected || draft.trim().length === 0 || pending !== null}
                >
                  {pending === "start" ? "Starting…" : "Start chat"}
                  <SendHorizontal size={15} aria-hidden="true" />
                </button>
                <p className="livechat-hint">An agent will reply as soon as possible.</p>
              </div>
            ) : (
              <>
                {waiting ? (
                  <div className="livechat-waiting" role="status">
                    <div className="livechat-typing" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </div>
                    <div>
                      <strong>Finding an agent</strong>
                      <p>You are in the queue. We will connect you as soon as someone is free.</p>
                    </div>
                  </div>
                ) : null}

                {assigned ? (
                  <p className="livechat-banner livechat-banner--ok">
                    <span className="livechat-status-dot" aria-hidden="true" />
                    {agent ? "You are chatting with " + agent.name : "An agent joined the chat"}
                  </p>
                ) : null}

                <LiveChatMessages
                  messages={messages}
                  viewerRole="CUSTOMER"
                  emptyHint="Send a message to start the conversation."
                />

                {typingAgent ? (
                  <div className="livechat-typing" aria-live="polite">
                    <span className="livechat-typing-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                    <span>{agent ? agent.name + " is typing…" : "Agent is typing…"}</span>
                  </div>
                ) : null}

                {ended ? (
                  <div className="livechat-ended">
                    <strong>This conversation has been closed</strong>
                    <p>Thanks for reaching out. You can start a new conversation any time.</p>
                    <button className="livechat-primary" type="button" onClick={clearConversation}>
                      Start New Chat
                    </button>
                  </div>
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
                        placeholder={
                          assigned ? "Write a message…" : "Add more details while you wait…"
                        }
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
                    <p className="livechat-composer-hint">
                      Enter to send · Shift + Enter for a new line
                    </p>

                    {confirmingEnd ? (
                      <div
                        className="livechat-confirm"
                        role="alertdialog"
                        aria-label="End chat confirmation"
                      >
                        <span>End this chat?</span>
                        <div className="livechat-confirm-actions">
                          <button
                            className="livechat-primary"
                            type="button"
                            onClick={end}
                            disabled={pending !== null}
                          >
                            {pending === "end" ? "Ending…" : "End chat"}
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
                        End chat
                      </button>
                    )}
                  </>
                )}
              </>
            )}

            {error ? (
              <div className="livechat-banner livechat-banner--offline" role="alert">
                <span>{error}</span>
                <button className="livechat-ghost" type="button" onClick={retry}>
                  Retry
                </button>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {!open ? (
        <button
          type="button"
          className="livechat-launcher"
          onClick={openPanel}
          aria-label="Chat with us"
        >
          <span className="livechat-launcher-icon" aria-hidden="true">
            <MessageCircle size={18} />
          </span>
          Chat with us
          {unread > 0 ? (
            <span className="livechat-badge" aria-label={unread + " unread messages"}>
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </button>
      ) : null}
    </div>
  );
}
