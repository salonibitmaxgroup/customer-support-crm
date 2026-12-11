import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { PaginatedCommentsResponse, TicketResponse } from "@crm/contracts";
import { PriorityBadge, StatusBadge } from "@/components/badges";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatThread } from "@/components/chat/chat-thread";
import { ConnectionStatus } from "@/components/connection-status";
import { formatDateTime } from "@/lib/format";
import { TicketLive } from "./ticket-live";

interface CustomerChatProps {
  ticket: TicketResponse;
  comments: PaginatedCommentsResponse;
  olderHref?: string;
}

/** Full-screen customer conversation, built on the shared chat components. */
export function CustomerChat({ ticket, comments, olderHref }: CustomerChatProps) {
  const reference = "#" + ticket.id.slice(-6).toUpperCase();
  const teamName = ticket.assignedAgent?.name ?? "Support team";

  return (
    <div className="chat-shell">
      <TicketLive ticketId={ticket.id} />

      <header className="chat-header">
        <div className="chat-header-top">
          <Link className="chat-back" href="/tickets" aria-label="Back to tickets">
            <ArrowLeft size={18} aria-hidden="true" />
          </Link>
          <div className="chat-header-main">
            <h1 className="chat-title">{ticket.subject}</h1>
            <p className="chat-subtitle">
              <span>{ticket.customer?.name ?? "You"}</span>
              {ticket.customer?.email ? <span>{ticket.customer.email}</span> : null}
              <span className="chat-meta-dot" aria-hidden="true">·</span>
              <span>{teamName}</span>
              <span className="chat-meta-dot" aria-hidden="true">·</span>
              <span>{reference}</span>
              <span className="chat-meta-dot" aria-hidden="true">·</span>
              <span className="chat-id mono">{ticket.id}</span>
              <span className="chat-meta-dot" aria-hidden="true">·</span>
              <span>Updated {formatDateTime(ticket.updatedAt)}</span>
            </p>
          </div>
          <ConnectionStatus />
          <div className="chat-header-badges">
            <StatusBadge status={ticket.status} />
            <PriorityBadge priority={ticket.priority} />
          </div>
        </div>
      </header>

      <ChatThread
        messages={comments.items}
        viewerRole="CUSTOMER"
        olderHref={olderHref}
        emptyTitle="Start the conversation"
        emptyHint="Send a message and the support team will reply here."
      />

      <ChatComposer ticketId={ticket.id} canPostInternal={false} />
    </div>
  );
}
