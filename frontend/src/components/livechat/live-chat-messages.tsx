"use client";

import { Fragment, useEffect, useRef } from "react";
import { Check, CheckCheck, MessageSquare } from "lucide-react";
import type { LiveChatMessageResponse, LiveChatSenderRole } from "@crm/contracts";

const TIME_FORMATTER = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
});

const DAY_FORMATTER = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
});

const FULL_FORMATTER = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

interface MessageStamp {
  label: string;
  title: string;
  day: string;
}

function stampOf(iso: string): MessageStamp {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { label: "", title: iso, day: "" };

  const today = new Date();
  const sameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();

  return {
    label: sameDay
      ? TIME_FORMATTER.format(date)
      : DAY_FORMATTER.format(date) + ", " + TIME_FORMATTER.format(date),
    title: FULL_FORMATTER.format(date),
    day: DAY_FORMATTER.format(date),
  };
}

const senderLabel = (message: LiveChatMessageResponse): string =>
  message.senderName ?? (message.senderRole === "CUSTOMER" ? "Customer" : "Support agent");

type Receipt = "sent" | "delivered" | "read";

const receiptOf = (message: LiveChatMessageResponse): Receipt =>
  message.readAt !== undefined
    ? "read"
    : message.deliveredAt !== undefined
      ? "delivered"
      : "sent";

const RECEIPT_LABEL: Record<Receipt, string> = {
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
};

function ReceiptTicks({ message }: { message: LiveChatMessageResponse }) {
  const receipt = receiptOf(message);
  return (
    <span
      className={"livechat-ticks livechat-ticks--" + receipt}
      title={RECEIPT_LABEL[receipt]}
      aria-label={RECEIPT_LABEL[receipt]}
    >
      {receipt === "sent" ? <Check size={12} aria-hidden="true" /> : <CheckCheck size={12} aria-hidden="true" />}
    </span>
  );
}

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return Math.round(bytes / 102.4) / 10 + " KB";
  return Math.round(bytes / 104857.6) / 10 + " MB";
};

interface LiveChatMessagesProps {
  messages: LiveChatMessageResponse[];
  viewerRole: LiveChatSenderRole;
  emptyHint?: string;
  highlightedMessageId?: string | null;
}

export function LiveChatMessages({
  messages,
  viewerRole,
  emptyHint = "No messages yet.",
  highlightedMessageId,
}: LiveChatMessagesProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  if (messages.length === 0) {
    return (
      <div className="livechat-empty">
        <MessageSquare size={22} aria-hidden="true" />
        <span className="livechat-muted">{emptyHint}</span>
      </div>
    );
  }

  return (
    <div className="livechat-thread" role="log" aria-label="Live chat messages">
      {messages.map((message, index) => {
        const mine = message.senderRole === viewerRole;
        const stamp = stampOf(message.createdAt);
        const previous = index === 0 ? undefined : messages[index - 1];
        const showDay = previous === undefined || stampOf(previous.createdAt).day !== stamp.day;
        const roleClass =
          message.senderRole === "CUSTOMER"
            ? "livechat-bubble--customer"
            : "livechat-bubble--agent";

        return (
          <Fragment key={message.id}>
            {showDay ? (
              <div className="livechat-day">
                <span>{stamp.day}</span>
              </div>
            ) : null}
            <div
              id={"livechat-message-" + message.id}
              className={
                "livechat-row " +
                (mine ? "livechat-row--mine" : "livechat-row--theirs") +
                (highlightedMessageId === message.id ? " livechat-row--highlight" : "")
              }
            >
              <div
                className={
                  "livechat-bubble " +
                  roleClass +
                  (mine ? " livechat-bubble--mine" : " livechat-bubble--theirs")
                }
              >
                <div className="livechat-bubble-meta">
                  <span>{senderLabel(message)}</span>
                  <time dateTime={message.createdAt} title={stamp.title}>
                    {stamp.label}
                  </time>
                  {mine ? <ReceiptTicks message={message} /> : null}
                </div>
                <p className="livechat-bubble-body">{message.message}</p>
                {message.attachments !== undefined && message.attachments.length > 0 ? (
                  <ul className="livechat-attachments">
                    {message.attachments.map((attachment) => (
                      <li key={attachment.id} className="livechat-attachment">
                        <span className="livechat-attachment-name">{attachment.name}</span>
                        <span className="livechat-attachment-meta">
                          {attachment.mimeType} · {formatBytes(attachment.size)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          </Fragment>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
}
