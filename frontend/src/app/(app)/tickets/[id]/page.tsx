import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import type { TicketResponse } from "@crm/contracts";
import { ActivityTimeline } from "@/components/activity-timeline";
import { PriorityBadge, StatusBadge } from "@/components/badges";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatThread } from "@/components/chat/chat-thread";
import { TenantRequired } from "@/components/tenant-required";
import { listAgents } from "@/lib/agents";
import { listTicketActivities } from "@/lib/activities";
import { listComments } from "@/lib/comments";
import { ApiError } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { ticketChannelLabel } from "@/lib/ticket-options";
import { getTicket } from "@/lib/tickets";
import { AgentChat } from "./agent-chat";
import { AssignTicketForm } from "./assign-ticket-form";
import { CustomerChat } from "./customer-chat";
import { UpdateTicketForm } from "./update-ticket-form";
import { TicketLive } from "./ticket-live";

export const metadata: Metadata = {
  title: "Ticket",
};

const MESSAGE_PAGE_SIZE = 100;

interface TicketDetailPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function TicketDetailPage({ params, searchParams }: TicketDetailPageProps) {
  const user = await requireUser();

  if (user.role === "SUPER_ADMIN") {
    return <TenantRequired />;
  }

  const { id } = await params;

  const ticket: TicketResponse = await getTicket(id).catch((error: unknown) => {
    if (error instanceof ApiError && error.statusCode === 404) notFound();
    throw error;
  });

  // Messages are stored oldest-first. Show the newest page by default and let
  // ?mpage= step back through earlier pages.
  const search = await searchParams;
  const requestedPage = Number.parseInt(firstValue(search.mpage) ?? "", 10);
  const firstPage = await listComments(ticket.id, { limit: MESSAGE_PAGE_SIZE });
  const lastPage = firstPage.totalPages > 0 ? firstPage.totalPages : 1;
  const messagePage =
    Number.isFinite(requestedPage) && requestedPage > 0
      ? Math.min(requestedPage, lastPage)
      : lastPage;
  const comments =
    messagePage === 1
      ? firstPage
      : await listComments(ticket.id, { limit: MESSAGE_PAGE_SIZE, page: messagePage });
  const olderHref =
    comments.page > 1 ? "/tickets/" + ticket.id + "?mpage=" + (comments.page - 1) : undefined;

  if (user.role === "CUSTOMER") {
    return <CustomerChat ticket={ticket} comments={comments} olderHref={olderHref} />;
  }

  // The agent panel is the shared chat plus a status-only control. It has no
  // update form, assignment form or internal note composer.
  if (user.role === "AGENT") {
    return <AgentChat ticket={ticket} comments={comments} olderHref={olderHref} />;
  }

  const canEditWorkflow = user.role === "ADMIN";
  const canAssign = user.role === "ADMIN";

  // The agent directory is admin-only, so only load it for admins.
  const agents = canAssign ? (await listAgents({ status: "ACTIVE", limit: 100 })).items : [];
  const activities = await listTicketActivities(ticket.id, { limit: 20 });

  const customerLabel = ticket.customer
    ? ticket.customer.name + " (" + ticket.customer.email + ")"
    : ticket.customerId;
  const agentLabel = ticket.assignedAgent
    ? ticket.assignedAgent.name + " (" + ticket.assignedAgent.email + ")"
    : "Unassigned";

  return (
    <div className="page">
      <TicketLive ticketId={ticket.id} />
      <div data-reveal>
        <Link className="back-link" href="/tickets">
          <ArrowLeft size={14} aria-hidden="true" /> Back to tickets
        </Link>
      </div>

      <header className="detail-header" data-reveal>
        <p className="eyebrow">Ticket</p>
        <h1 className="detail-title">{ticket.subject}</h1>
        <div className="detail-badges">
          <StatusBadge status={ticket.status} />
          <PriorityBadge priority={ticket.priority} />
          <span className="badge badge--neutral">{ticketChannelLabel(ticket.channel)}</span>
        </div>
      </header>

      <div className="detail-layout">
        <div className="stack">
          <section className="panel" aria-labelledby="description-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="description-title">
                Description
              </h2>
            </div>
            <p className="detail-description">{ticket.description}</p>
          </section>

          <section className="panel chat-panel" aria-labelledby="conversation-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="conversation-title">
                Conversation
              </h2>
              <p className="muted small">
                {comments.total} {comments.total === 1 ? "message" : "messages"}
              </p>
            </div>

            {comments.page < lastPage ? (
              <p className="muted small">
                Viewing an older page.{" "}
                <Link href={"/tickets/" + ticket.id}>Jump to the latest messages</Link>
              </p>
            ) : null}

            <ChatThread
              messages={comments.items}
              viewerRole="STAFF"
              olderHref={olderHref}
              emptyTitle="No messages yet"
              emptyHint="Start the conversation below."
            />

            <ChatComposer ticketId={ticket.id} canPostInternal={canEditWorkflow} />
          </section>

          <section className="panel" aria-labelledby="update-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="update-title">
                Update ticket
              </h2>
            </div>
            <UpdateTicketForm ticket={ticket} canEditWorkflow={canEditWorkflow} />
          </section>
        </div>

        <div className="stack">
          <section className="panel" aria-labelledby="details-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="details-title">
                Details
              </h2>
            </div>
            <dl className="meta-list">
              <div className="meta-item">
                <dt className="meta-label">Ticket id</dt>
                <dd className="meta-value mono">{ticket.id}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Customer</dt>
                <dd className="meta-value">{customerLabel}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Assigned agent</dt>
                <dd className="meta-value">{agentLabel}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Created</dt>
                <dd className="meta-value">{formatDateTime(ticket.createdAt)}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Updated</dt>
                <dd className="meta-value">{formatDateTime(ticket.updatedAt)}</dd>
              </div>
            </dl>
          </section>

          <section className="panel" aria-labelledby="activity-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="activity-title">
                Activity history
              </h2>
              <p className="muted small">{activities.total} events</p>
            </div>
            <ActivityTimeline activities={activities.items} />
            {activities.totalPages > 1 ? (
              <p className="muted small">
                Showing the latest {activities.limit} of {activities.total} events.
              </p>
            ) : null}
          </section>

          {canAssign ? (
            <section className="panel" aria-labelledby="assign-title" data-reveal>
              <div className="panel-header">
                <h2 className="panel-title" id="assign-title">
                  Assign agent
                </h2>
              </div>
              <AssignTicketForm
                ticketId={ticket.id}
                currentAgentId={ticket.assignedAgentId}
                agents={agents}
              />
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}