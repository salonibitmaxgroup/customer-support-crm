import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import type { TicketResponse } from "@crm/contracts";
import { TicketLive } from "@/app/(app)/tickets/[id]/ticket-live";
import { ActivityTimeline } from "@/components/activity-timeline";
import { PriorityBadge, StatusBadge } from "@/components/badges";
import { AdminAssignTicketForm, AdminUpdateTicketForm } from "@/components/admin/ticket-forms";
import { ChatThread } from "@/components/chat/chat-thread";
import { PageHeader } from "@/components/page-header";
import { listTicketActivities } from "@/lib/activities";
import { listAgents } from "@/lib/agents";
import { ApiError } from "@/lib/api";
import { getTicket } from "@/lib/tickets";
import { listComments } from "@/lib/comments";
import { formatDateTime } from "@/lib/format";
import { ticketChannelLabel } from "@/lib/ticket-options";

export const metadata: Metadata = { title: "Manage ticket" };

const MESSAGE_PAGE_SIZE = 100;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdminTicketDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const ticket: TicketResponse = await getTicket(id).catch((error: unknown) => {
    if (error instanceof ApiError && error.statusCode === 404) notFound();
    throw error;
  });

  const search = await searchParams;
  const requestedPage = Number.parseInt(firstValue(search.mpage) ?? "", 10);
  const firstPage = await listComments(ticket.id, { limit: MESSAGE_PAGE_SIZE });
  const lastPage = firstPage.totalPages > 0 ? firstPage.totalPages : 1;
  const messagePage = Number.isFinite(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, lastPage) : lastPage;
  const comments = messagePage === 1 ? firstPage : await listComments(ticket.id, { limit: MESSAGE_PAGE_SIZE, page: messagePage });
  const olderHref = comments.page > 1 ? `/admin/tickets/${ticket.id}?mpage=${comments.page - 1}` : undefined;

  const [agents, activities] = await Promise.all([
    listAgents({ status: "ACTIVE", limit: 100 }),
    listTicketActivities(ticket.id, { limit: 20 }),
  ]);

  const customerLabel = ticket.customer ? `${ticket.customer.name} (${ticket.customer.email})` : ticket.customerId;
  const agentLabel = ticket.assignedAgent ? `${ticket.assignedAgent.name} (${ticket.assignedAgent.email})` : "Unassigned";

  return (
    <div className="page">
      <TicketLive ticketId={ticket.id} />
      <div data-reveal>
        <Link className="back-link" href="/admin/tickets"><ArrowLeft size={14} aria-hidden="true" /> Back to tickets</Link>
      </div>

      <PageHeader
        eyebrow="Ticket management"
        title={ticket.subject}
        description={`#${ticket.id.slice(-6).toUpperCase()} · ${ticketChannelLabel(ticket.channel)} · Created ${formatDateTime(ticket.createdAt)}`}
        actions={<><StatusBadge status={ticket.status} /><PriorityBadge priority={ticket.priority} /></>}
      />

      <div className="detail-layout">
        <div className="stack">
          <section className="panel" aria-labelledby="admin-ticket-description" data-reveal>
            <div className="panel-header"><h2 className="panel-title" id="admin-ticket-description">Description</h2></div>
            <p className="detail-description">{ticket.description}</p>
          </section>

          <section className="panel chat-panel" aria-labelledby="admin-ticket-conversation" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="admin-ticket-conversation">Conversation</h2>
              <p className="muted small">{comments.total} {comments.total === 1 ? "message" : "messages"}</p>
            </div>
            {comments.page < lastPage ? (
              <p className="muted small">Viewing an older page. <Link href={`/admin/tickets/${ticket.id}`}>Jump to the latest messages</Link></p>
            ) : null}
            <ChatThread
              messages={comments.items}
              viewerRole="STAFF"
              olderHref={olderHref}
              emptyTitle="No messages yet"
              emptyHint="Customer messages appear here."
            />
          </section>
        </div>

        <div className="stack">
          <section className="panel" aria-labelledby="admin-ticket-details" data-reveal>
            <div className="panel-header"><h2 className="panel-title" id="admin-ticket-details">Details</h2></div>
            <dl className="meta-list">
              <div className="meta-item"><dt className="meta-label">Ticket id</dt><dd className="meta-value mono">{ticket.id}</dd></div>
              <div className="meta-item"><dt className="meta-label">Customer</dt><dd className="meta-value">{customerLabel}</dd></div>
              <div className="meta-item"><dt className="meta-label">Assigned agent</dt><dd className="meta-value">{agentLabel}</dd></div>
              <div className="meta-item"><dt className="meta-label">Channel</dt><dd className="meta-value">{ticketChannelLabel(ticket.channel)}</dd></div>
              <div className="meta-item"><dt className="meta-label">Created</dt><dd className="meta-value">{formatDateTime(ticket.createdAt)}</dd></div>
              <div className="meta-item"><dt className="meta-label">Last updated</dt><dd className="meta-value">{formatDateTime(ticket.updatedAt)}</dd></div>
            </dl>
          </section>

          <section className="panel" aria-labelledby="admin-ticket-assign" data-reveal>
            <div className="panel-header"><h2 className="panel-title" id="admin-ticket-assign">Agent assignment</h2></div>
            <AdminAssignTicketForm ticketId={ticket.id} currentAgentId={ticket.assignedAgentId} agents={agents.items} />
          </section>

          <section className="panel" aria-labelledby="admin-ticket-update" data-reveal>
            <div className="panel-header"><h2 className="panel-title" id="admin-ticket-update">Update workflow</h2></div>
            <AdminUpdateTicketForm ticket={ticket} />
          </section>

          <section className="panel" aria-labelledby="admin-ticket-activity" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="admin-ticket-activity">Activity history</h2>
              <p className="muted small">{activities.total} events</p>
            </div>
            <ActivityTimeline activities={activities.items} />
          </section>
        </div>
      </div>
    </div>
  );
}
