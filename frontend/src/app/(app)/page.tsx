import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, CircleDot, Clock, MessageSquare, Ticket } from "lucide-react";
import type { TicketStatus } from "@crm/contracts";
import { AnimatedNumber } from "@/components/animated-number";
import { PriorityBadge, StatusBadge } from "@/components/badges";
import { PriorityBars, StatusDonut, type ChartDatum } from "@/components/dashboard-charts";
import { DashboardHero } from "@/components/dashboard-hero";
import { EmptyState } from "@/components/empty-state";
import { ServiceUnavailable } from "@/components/service-unavailable";
import { TenantRequired } from "@/components/tenant-required";
import { isApiUnavailable, requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { TICKET_PRIORITY_OPTIONS, TICKET_STATUS_OPTIONS } from "@/lib/ticket-options";
import { listTickets } from "@/lib/tickets";

export const metadata: Metadata = {
  title: "Dashboard",
};

const STATUS_COLORS = ["#b7d894", "#36415a", "#e0f8c7", "#7e9a64", "#c9d1c3"];
const PRIORITY_COLORS = ["#cbd8c0", "#b7d894", "#6c7c97", "#202734"];


export default async function DashboardPage() {
  const user = await requireUser();

  if (user.role === "SUPER_ADMIN") {
    return <TenantRequired />;
  }

  // Admins have a dedicated dashboard without chat or ticket creation.
  if (user.role === "ADMIN") {
    redirect("/admin");
  }

  let dashboardData;
  try {
    dashboardData = await Promise.all([
      listTickets({ limit: 1 }),
      listTickets({ limit: 5 }),
      Promise.all(
        TICKET_STATUS_OPTIONS.map((option) => listTickets({ limit: 1, status: option.value })),
      ),
      Promise.all(
        TICKET_PRIORITY_OPTIONS.map((option) => listTickets({ limit: 1, priority: option.value })),
      ),
    ]);
  } catch (error) {
    // Keep the page usable during a temporary outage instead of failing with
    // an unexpected 500. Real application errors still propagate.
    if (isApiUnavailable(error)) return <ServiceUnavailable />;
    throw error;
  }
  const [total, recent, statusResults, priorityResults] = dashboardData;

  const statusCounts = new Map<TicketStatus, number>(
    TICKET_STATUS_OPTIONS.map(
      (option, index) => [option.value, statusResults[index]?.total ?? 0] as const,
    ),
  );
  const unresolved = TICKET_STATUS_OPTIONS.filter(
    (option) => option.value !== "RESOLVED" && option.value !== "CLOSED",
  ).reduce((sum, option) => sum + (statusCounts.get(option.value) ?? 0), 0);

  const statusData: ChartDatum[] = TICKET_STATUS_OPTIONS.map((option, index) => ({
    name: option.label,
    value: statusResults[index]?.total ?? 0,
    color: STATUS_COLORS[index] ?? "#c9d1c3",
  }));
  const priorityData: ChartDatum[] = TICKET_PRIORITY_OPTIONS.map((option, index) => ({
    name: option.label,
    value: priorityResults[index]?.total ?? 0,
    color: PRIORITY_COLORS[index] ?? "#cbd8c0",
  }));

  const firstName = user.name.split(" ")[0] || user.name;
  const canCreate = user.role === "CUSTOMER";
  const today = formatDate(new Date().toISOString());

  const kpis = [
    { label: "Total tickets", value: total.total, hint: "Visible to you", icon: Ticket },
    { label: "Unresolved", value: unresolved, hint: "Needs attention", icon: CircleDot },
    {
      label: "Open",
      value: statusCounts.get("OPEN") ?? 0,
      hint: "Awaiting first action",
      icon: Clock,
    },
    {
      label: "Resolved",
      value: statusCounts.get("RESOLVED") ?? 0,
      hint: "Solution delivered",
      icon: CheckCircle2,
    },
  ];

  return (
    <div className="page">
      <DashboardHero
        eyebrow={user.role === "AGENT" ? "Support workspace" : "Your support"}
        greeting={`Welcome back, ${firstName}`}
        title={user.role === "AGENT" ? "Agent Dashboard" : "Customer Dashboard"}
        subtitle={
          user.role === "AGENT"
            ? "Manage your assigned tickets and support conversations."
            : "Track your support requests and stay updated on your conversations."
        }
        date={today}
        actions={
          <>
            {canCreate ? (
              <Link className="btn btn--primary" href="/tickets/new">
                Create ticket
              </Link>
            ) : null}
            <Link className="btn btn--on-dark" href="/tickets">
              <MessageSquare size={16} aria-hidden="true" />
              {user.role === "CUSTOMER" ? "Chat with support" : "Chat inbox"}
            </Link>
          </>
        }
      />

      <div className="stat-grid">
        {kpis.map(({ label, value, hint, icon: Icon }) => (
          <article className="stat-card" data-reveal key={label}>
            <div className="stat-top">
              <span className="stat-label">{label}</span>
              <span className="stat-icon" aria-hidden="true">
                <Icon size={18} />
              </span>
            </div>
            <span className="stat-value">
              <AnimatedNumber value={value} />
            </span>
            <span className="stat-hint">{hint}</span>
          </article>
        ))}
      </div>

      <div className="dashboard-grid dashboard-grid--overview">
        <section className="panel" aria-labelledby="status-chart-title" data-reveal>
          <div className="panel-header">
            <h2 className="panel-title" id="status-chart-title">
              Status distribution
            </h2>
            <span className="badge badge--neutral">{total.total} total</span>
          </div>
          {total.total === 0 ? (
            <EmptyState icon="0" title="No ticket data yet">
              Status distribution appears once tickets exist.
            </EmptyState>
          ) : (
            <StatusDonut data={statusData} total={total.total} />
          )}
        </section>

        <section className="panel" aria-labelledby="priority-chart-title" data-reveal>
          <div className="panel-header">
            <h2 className="panel-title" id="priority-chart-title">
              Priority mix
            </h2>
          </div>
          {total.total === 0 ? (
            <EmptyState icon="0" title="No ticket data yet">
              Priority distribution appears once tickets exist.
            </EmptyState>
          ) : (
            <PriorityBars data={priorityData} />
          )}
        </section>
        <section className="panel" aria-labelledby="recent-title" data-reveal>
          <div className="panel-header">
            <h2 className="panel-title" id="recent-title">
              Recent tickets
            </h2>
          </div>

          {recent.items.length === 0 ? (
            <EmptyState icon="T" title="No tickets yet">
              {user.role === "CUSTOMER" ? (
                <>
                  Create your first ticket from the <Link href="/tickets/new">new ticket</Link>{" "}
                  page.
                </>
              ) : (
                "New tickets will appear here when customers create them."
              )}
            </EmptyState>
          ) : (
            <ul className="ticket-list">
              {recent.items.map((ticket) => (
                <li className="ticket-row" key={ticket.id} data-reveal-row>
                  <div className="ticket-main">
                    <Link className="ticket-subject" href={`/tickets/${ticket.id}`}>
                      {ticket.subject}
                    </Link>
                    <div className="ticket-meta">
                      <span>{ticket.channel}</span>
                      <span>Priority {ticket.priority.toLowerCase()}</span>
                    </div>
                  </div>
                  <div className="ticket-badges">
                    <PriorityBadge priority={ticket.priority} />
                    <StatusBadge status={ticket.status} />
                  </div>
                  <span className="ticket-date">{formatDate(ticket.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
