"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { Lock, MessageSquare } from "lucide-react";
import type { CommentResponse } from "@crm/contracts";

interface ChatThreadProps {
  messages: CommentResponse[];
  viewerRole: "CUSTOMER" | "STAFF";
  /** Server-side href that reloads older messages, when more exist. */
  olderHref?: string;
  emptyTitle?: string;
  emptyHint?: string;
}

const DAY_FORMATTER = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
});
const TIME_FORMATTER = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
});

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

function sideOf(
  message: CommentResponse,
  viewerRole: "CUSTOMER" | "STAFF",
): "mine" | "theirs" {
  const fromCustomer = message.author?.role === "CUSTOMER";
  return fromCustomer === (viewerRole === "CUSTOMER") ? "mine" : "theirs";
}

/** Shared chat transcript for the customer and staff panels. */
export function ChatThread({
  messages,
  viewerRole,
  olderHref,
  emptyTitle,
  emptyHint,
}: ChatThreadProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const count = messages.length;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [count]);

  if (count === 0) {
    return (
      <div className="chat-empty">
        <span className="chat-empty-icon" aria-hidden="true">
          <MessageSquare size={22} />
        </span>
        <p className="chat-empty-title">{emptyTitle ?? "No messages yet"}</p>
        <p className="muted small">
          {emptyHint ?? "Send the first message to start the conversation."}
        </p>
      </div>
    );
  }

  let previousDay = "";
  return (
    <div className={"chat-thread chat-thread--" + (viewerRole === "CUSTOMER" ? "customer" : "staff")} role="log" aria-label="Conversation">
      {olderHref ? (
        <Link className="chat-older" href={olderHref}>
          Load earlier messages
        </Link>
      ) : null}
      {messages.map((message) => {
        const day = dayKey(message.createdAt);
        const separator = day !== previousDay ? day : null;
        previousDay = day;
        const side = sideOf(message, viewerRole);
        const internal = message.visibility === "INTERNAL";
        return (
          <div key={message.id}>
            {separator ? (
              <div className="chat-day">
                <span>{DAY_FORMATTER.format(new Date(message.createdAt))}</span>
              </div>
            ) : null}
            <div className={"chat-row chat-row--" + side}>
              <div
                className={
                  "chat-bubble chat-bubble--" +
                  side +
                  (internal ? " chat-bubble--internal" : "")
                }
              >
                <div className="chat-bubble-meta">
                  <span className="chat-bubble-author">
                    {message.author?.name ?? "Support team"}
                  </span>
                  {internal ? (
                    <span className="chat-bubble-tag">
                      <Lock size={11} aria-hidden="true" /> Internal
                    </span>
                  ) : null}
                  <time dateTime={message.createdAt}>
                    {TIME_FORMATTER.format(new Date(message.createdAt))}
                  </time>
                </div>
                <p className="chat-bubble-body">{message.body}</p>
              </div>
            </div>
          </div>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
}