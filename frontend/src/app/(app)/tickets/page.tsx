import type { Metadata } from "next";
import Link from "next/link";
import { MessageSquare } from "lucide-react";
import type { TicketListQuery } from "@crm/contracts";
import { PriorityBadge, StatusBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { TenantRequired } from "@/components/tenant-required";
import { requireUser } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  isTicketPriority,
  isTicketStatus,
  TICKET_PRIORITY_OPTIONS,
  TICKET_STATUS_OPTIONS,
} from "@/lib/ticket-options";
import { listTickets } from "@/lib/tickets";

export const metadata: Metadata = {
  title: "Tickets",
};

const PAGE_SIZE = 20;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function buildHref(query: TicketListQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.priority) params.set("priority", query.priority);
  if (query.search) params.set("search", query.search);
  if (page > 1) params.set("page", String(page));
  const queryString = params.toString();
  return queryString.length > 0 ? `/tickets?${queryString}` : "/tickets";
}

function scopeNote(role: string): string {
  if (role === "CUSTOMER") return "Showing your own tickets.";
  if (role === "AGENT") return "Showing tickets assigned to you.";
  return "Showing all tickets in your workspace.";
}

interface TicketsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function TicketsPage({ searchParams }: TicketsPageProps) {
  const user = await requireUser();

  if (user.role === "SUPER_ADMIN") {
    return <TenantRequired />;
  }

  const params = await searchParams;
  const statusParam = firstValue(params.status);
  const priorityParam = firstValue(params.priority);
  const searchParam = firstValue(params.search)?.trim() ?? "";
  const pageParam = Number.parseInt(firstValue(params.page) ?? "1", 10);

  const query: TicketListQuery = {
    page: Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1,
    limit: PAGE_SIZE,
  };
  if (statusParam && isTicketStatus(statusParam)) query.status = statusParam;
  if (priorityParam && isTicketPriority(priorityParam)) query.priority = priorityParam;
  if (searchParam) query.search = searchParam.slice(0, 200);

  const tickets = await listTickets(query);
  const hasFilters = Boolean(query.status || query.priority || query.search);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Support queue"
        title="Tickets"
        description={scopeNote(user.role)}
        actions={
          user.role === "CUSTOMER" || user.role === "ADMIN" ? (
            <Link className="btn btn--primary" href="/tickets/new">
              New ticket
            </Link>
          ) : null
        }
      />

      <form className="filters" action="/tickets" method="get" data-reveal>
        <div className="field">
          <label className="label" htmlFor="search">
            Search
          </label>
          <input
            id="search"
            className="input"
            type="search"
            name="search"
            placeholder="Subject or description"
            maxLength={200}
            defaultValue={query.search ?? ""}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="status">
            Status
          </label>
          <select id="status" className="select" name="status" defaultValue={query.status ?? ""}>
            <option value="">All statuses</option>
            {TICKET_STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="priority">
            Priority
          </label>
          <select
            id="priority"
            className="select"
            name="priority"
            defaultValue={query.priority ?? ""}
          >
            <option value="">All priorities</option>
            {TICKET_PRIORITY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="filters-actions">
          <button className="btn btn--primary" type="submit">
            Apply
          </button>
          {hasFilters ? (
            <Link className="btn btn--ghost" href="/tickets">
              Clear
            </Link>
          ) : null}
        </div>
      </form>

      <div className="panel-header list-summary" data-reveal>
        <p className="muted small">
          {tickets.total} {tickets.total === 1 ? "ticket" : "tickets"}
          {hasFilters ? " match your filters" : ""}
        </p>
      </div>

      {tickets.items.length === 0 ? (
        hasFilters ? (
          <div className="panel" data-reveal>
            <EmptyState icon="?" title="No tickets match your filters">
              <Link href="/tickets">Clear the filters</Link> to see every ticket in
              your scope.
            </EmptyState>
          </div>
        ) : (
          <div className="panel" data-reveal>
            <EmptyState icon="T" title="No tickets yet">
              {user.role === "CUSTOMER" ? (
                <>
                  Open your first request from the{" "}
                  <Link href="/tickets/new">new ticket</Link> page.
                </>
              ) : (
                "New tickets will appear here when customers create them."
              )}
            </EmptyState>
          </div>
        )
      ) : user.role === "AGENT" ? (
        <ul className="chat-launch-list">
          {tickets.items.map((ticket) => (
            <li key={ticket.id}>
              <Link className="chat-launch-card" href={"/tickets/" + ticket.id}>
                <div className="chat-launch-top">
                  <span className="chat-launch-subject">{ticket.subject}</span>
                  <span className="chat-launch-date">
                    {formatDateTime(
                      ticket.lastMessage?.createdAt ?? ticket.updatedAt,
                    )}
                  </span>
                </div>
                <p className="chat-launch-preview">
                  {ticket.lastMessage?.body ?? "No messages yet"}
                </p>
                <div className="chat-launch-meta">
                  <StatusBadge status={ticket.status} />
                  <span className="muted small">
                    {ticket.customer?.name ?? "Customer"}
                  </span>
                  <span className="muted small">
                    #{ticket.id.slice(-6).toUpperCase()}
                  </span>
                  <span className="chat-launch-open"><MessageSquare size={14} aria-hidden="true" /> Chat</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : user.role === "CUSTOMER" ? (
        <ul className="chat-launch-list">
          {tickets.items.map((ticket) => (
            <li key={ticket.id}>
              <Link className="chat-launch-card" href={"/tickets/" + ticket.id}>
                <div className="chat-launch-top">
                  <span className="chat-launch-subject">{ticket.subject}</span>
                  <span className="chat-launch-date">{formatDate(ticket.updatedAt)}</span>
                </div>
                <p className="chat-launch-preview">
                  {ticket.lastMessage?.body ?? ticket.description}
                </p>
                <div className="chat-launch-meta">
                  <StatusBadge status={ticket.status} />
                  <PriorityBadge priority={ticket.priority} />
                  <span className="muted small">#{ticket.id.slice(-6).toUpperCase()}</span>
                  <span className="chat-launch-open"><MessageSquare size={14} aria-hidden="true" /> Chat</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="ticket-list">
          {tickets.items.map((ticket) => (
            <li className="ticket-row" key={ticket.id} data-reveal-row>
              <div className="ticket-main">
                <Link className="ticket-subject" href={`/tickets/${ticket.id}`}>
                  {ticket.subject}
                </Link>
                <div className="ticket-meta">
                  <span>{ticket.channel}</span>
                  <span>{ticket.customer ? ticket.customer.name : "Customer"}</span>
                  <span>
                    {ticket.assignedAgent
                      ? `Agent: ${ticket.assignedAgent.name}`
                      : "Unassigned"}
                  </span>
                  <span>Updated {formatDate(ticket.updatedAt)}</span>
                </div>
              </div>
              <div className="ticket-badges">
                <PriorityBadge priority={ticket.priority} />
                <StatusBadge status={ticket.status} />
                <Link className="btn btn--ghost btn--sm ticket-chat-link" href={`/tickets/${ticket.id}`}>
                  <MessageSquare size={14} aria-hidden="true" /> Chat
                </Link>
              </div>
              <span className="ticket-date">{formatDate(ticket.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}

      <Pagination
        page={tickets.page}
        totalPages={tickets.totalPages}
        buildHref={(page) => buildHref(query, page)}
      />
    </div>
  );
}

