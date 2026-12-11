import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { PaginatedCommentsResponse, TicketResponse } from "@crm/contracts";
import { StatusBadge } from "@/components/badges";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatThread } from "@/components/chat/chat-thread";
import { formatDateTime } from "@/lib/format";
import { AgentStatusForm } from "./agent-status-form";
import { TicketLive } from "./ticket-live";

interface AgentChatProps {
  ticket: TicketResponse;
  comments: PaginatedCommentsResponse;
  olderHref?: string;
}

/**
 * Full-screen agent conversation. It reuses the exact shared ChatThread and
 * ChatComposer as the customer panel; only the viewer role differs.
 */
export function AgentChat({ ticket, comments, olderHref }: AgentChatProps) {
  const reference = "#" + ticket.id.slice(-6).toUpperCase();
  const customerName = ticket.customer?.name ?? "Customer";

  return (
    <div className="chat-shell">
      <TicketLive ticketId={ticket.id} />

      <header className="chat-header">
        <div className="chat-header-top">
          <Link className="chat-back" href="/tickets" aria-label="Back to inbox">
            <ArrowLeft size={18} aria-hidden="true" />
          </Link>
          <div className="chat-header-main">
            <h1 className="chat-title">{ticket.subject}</h1>
            <p className="chat-subtitle">
              <span>{customerName}</span>
              {ticket.customer?.email ? <span>{ticket.customer.email}</span> : null}
              <span className="chat-meta-dot" aria-hidden="true">·</span>
              <span>{reference}</span>
              <span className="chat-meta-dot" aria-hidden="true">·</span>
              <span className="chat-id mono">{ticket.id}</span>
              <span className="chat-meta-dot" aria-hidden="true">·</span>
              <span>Updated {formatDateTime(ticket.updatedAt)}</span>
            </p>
          </div>
          <div className="chat-header-badges">
            <StatusBadge status={ticket.status} />
          </div>
        </div>
        <AgentStatusForm ticketId={ticket.id} status={ticket.status} />
      </header>

      <ChatThread
        messages={comments.items}
        viewerRole="STAFF"
        olderHref={olderHref}
        emptyTitle="No messages yet"
        emptyHint="Send the first public reply to the customer."
      />

      <ChatComposer ticketId={ticket.id} canPostInternal={false} />
    </div>
  );
}
