import type { Metadata } from "next";
import Link from "next/link";
import { PriorityBadge, StatusBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { listAdminTickets, type AdminTicketListQuery } from "@/lib/admin";
import { listAgents } from "@/lib/agents";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  TICKET_CHANNEL_OPTIONS,
  TICKET_PRIORITY_OPTIONS,
  TICKET_STATUS_OPTIONS,
  isTicketChannel,
  isTicketPriority,
  isTicketStatus,
  ticketChannelLabel,
} from "@/lib/ticket-options";

export const metadata: Metadata = { title: "Tickets" };

const PAGE_SIZE = 20;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function buildHref(query: AdminTicketListQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.priority) params.set("priority", query.priority);
  if (query.channel) params.set("channel", query.channel);
  if (query.assignedAgentId) params.set("assignedAgentId", query.assignedAgentId);
  if (query.unassigned) params.set("unassigned", "true");
  if (query.search) params.set("search", query.search);
  if (query.sortBy) params.set("sortBy", query.sortBy);
  if (query.sortDir) params.set("sortDir", query.sortDir);
  if (page > 1) params.set("page", String(page));
  const value = params.toString();
  return value.length > 0 ? `/admin/tickets?${value}` : "/admin/tickets";
}

export default async function AdminTicketsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const search = firstValue(params.search)?.trim() ?? "";
  const statusParam = firstValue(params.status);
  const priorityParam = firstValue(params.priority);
  const channelParam = firstValue(params.channel);
  const agentParam = firstValue(params.assignedAgentId);
  const unassignedParam = firstValue(params.unassigned);
  const sortByParam = firstValue(params.sortBy);
  const sortDirParam = firstValue(params.sortDir);
  const pageParam = Number.parseInt(firstValue(params.page) ?? "1", 10);

  const query: AdminTicketListQuery = {
    page: Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1,
    limit: PAGE_SIZE,
  };
  if (statusParam && isTicketStatus(statusParam)) query.status = statusParam;
  if (priorityParam && isTicketPriority(priorityParam)) query.priority = priorityParam;
  if (channelParam && isTicketChannel(channelParam)) query.channel = channelParam;
  if (agentParam && /^[a-f0-9]{24}$/i.test(agentParam)) query.assignedAgentId = agentParam;
  if (unassignedParam === "true") query.unassigned = true;
  if (search) query.search = search.slice(0, 200);
  if (sortByParam === "updatedAt" || sortByParam === "createdAt") query.sortBy = sortByParam;
  if (sortDirParam === "asc" || sortDirParam === "desc") query.sortDir = sortDirParam;

  const [tickets, agents] = await Promise.all([
    listAdminTickets(query),
    listAgents({ status: "ACTIVE", limit: 100 }),
  ]);
  const hasCustomSort = Boolean(
    (query.sortBy && query.sortBy !== "createdAt") || (query.sortDir && query.sortDir !== "desc"),
  );
  const hasFilters = Boolean(
    query.status || query.priority || query.channel || query.assignedAgentId || query.unassigned || query.search || hasCustomSort,
  );
  const hasAdvancedFilters = Boolean(query.channel || query.unassigned || hasCustomSort);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Administration"
        title="Tickets"
        description="Every ticket in your company. Open a ticket to review it and assign an agent."
      />

      <form className="filters filters--tickets" action="/admin/tickets" method="get" data-reveal>
        <div className="field field--search">
          <label className="label" htmlFor="ticket-search">Search</label>
          <input id="ticket-search" className="input" type="search" name="search" placeholder="Ticket id, subject or customer" maxLength={200} defaultValue={query.search ?? ""} />
        </div>
        <div className="field">
          <label className="label" htmlFor="ticket-status">Status</label>
          <select id="ticket-status" className="select" name="status" defaultValue={query.status ?? ""}>
            <option value="">All statuses</option>
            {TICKET_STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="ticket-priority">Priority</label>
          <select id="ticket-priority" className="select" name="priority" defaultValue={query.priority ?? ""}>
            <option value="">All priorities</option>
            {TICKET_PRIORITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="ticket-agent">Assigned agent</label>
          <select id="ticket-agent" className="select" name="assignedAgentId" defaultValue={query.assignedAgentId ?? ""}>
            <option value="">Any agent</option>
            {agents.items.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
          </select>
        </div>
        <div className="filters-actions">
          <button className="btn btn--primary" type="submit">Apply</button>
          {hasFilters ? <Link className="btn btn--ghost" href="/admin/tickets">Clear</Link> : null}
        </div>

        <details className="filters-advanced" open={hasAdvancedFilters}>
          <summary>
            <span>Advanced filters</span>
            <span className="muted small">Channel, sort order and unassigned tickets</span>
          </summary>
          <div className="filters-advanced-grid">
            <div className="field">
              <label className="label" htmlFor="ticket-channel">Mailbox / channel</label>
              <select id="ticket-channel" className="select" name="channel" defaultValue={query.channel ?? ""}>
                <option value="">All channels</option>
                {TICKET_CHANNEL_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor="ticket-sort">Sort by</label>
              <select id="ticket-sort" className="select" name="sortBy" defaultValue={query.sortBy ?? "createdAt"}>
                <option value="createdAt">Created date</option>
                <option value="updatedAt">Last updated</option>
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor="ticket-sort-dir">Direction</label>
              <select id="ticket-sort-dir" className="select" name="sortDir" defaultValue={query.sortDir ?? "desc"}>
                <option value="desc">Newest first</option>
                <option value="asc">Oldest first</option>
              </select>
            </div>
            <label className="checkbox-field">
              <input type="checkbox" name="unassigned" value="true" defaultChecked={query.unassigned} />
              Only unassigned tickets
            </label>
          </div>
        </details>
      </form>

      <p className="muted small list-summary">{tickets.total} {tickets.total === 1 ? "ticket" : "tickets"}{hasFilters ? " match your filters" : ""}</p>

      {tickets.items.length === 0 ? (
        <div className="panel" data-reveal>
          <EmptyState icon="T" title={hasFilters ? "No tickets match your filters" : "No tickets yet"}>
            {hasFilters ? <Link href="/admin/tickets">Clear the filters</Link> : "Tickets from customers appear here."}
          </EmptyState>
        </div>
      ) : (
        <div className="table-panel" data-reveal>
          <div className="table-wrap">
            <table className="table table--responsive table--tickets">
              <thead>
                <tr>
                  <th scope="col">Ticket</th>
                  <th scope="col">Customer</th>
                  <th scope="col">Priority</th>
                  <th scope="col">Status</th>
                  <th scope="col">Agent</th>
                  <th scope="col">Channel</th>
                  <th scope="col">Created</th>
                  <th scope="col">Updated</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {tickets.items.map((ticket) => (
                  <tr key={ticket.id}>
                    <td data-label="Ticket">
                      <div className="cell-stack">
                        <Link className="ticket-subject" href={`/admin/tickets/${ticket.id}`} title={ticket.subject}>{ticket.subject}</Link>
                        <span className="muted small mono">#{ticket.id.slice(-6).toUpperCase()}</span>
                      </div>
                    </td>
                    <td data-label="Customer">
                      {ticket.customer ? (
                        <div className="cell-stack">
                          <span className="cell-strong" title={ticket.customer.name}>{ticket.customer.name}</span>
                          <span className="muted small cell-truncate" title={ticket.customer.email}>{ticket.customer.email}</span>
                        </div>
                      ) : (
                        <span className="muted small">Customer</span>
                      )}
                    </td>
                    <td data-label="Priority"><PriorityBadge priority={ticket.priority} /></td>
                    <td data-label="Status"><StatusBadge status={ticket.status} /></td>
                    <td data-label="Agent">
                      {ticket.assignedAgent ? (
                        <span className="cell-truncate" title={ticket.assignedAgent.email}>{ticket.assignedAgent.name}</span>
                      ) : (
                        <span className="muted small">Unassigned</span>
                      )}
                    </td>
                    <td data-label="Channel">{ticketChannelLabel(ticket.channel)}</td>
                    <td data-label="Created"><span className="nowrap">{formatDate(ticket.createdAt)}</span></td>
                    <td data-label="Updated"><span className="nowrap">{formatDateTime(ticket.updatedAt)}</span></td>
                    <td className="table-actions" data-label="Actions"><Link className="btn btn--ghost btn--sm" href={`/admin/tickets/${ticket.id}`}>Manage</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Pagination page={tickets.page} totalPages={tickets.totalPages} buildHref={(page) => buildHref(query, page)} />
    </div>
  );
}
