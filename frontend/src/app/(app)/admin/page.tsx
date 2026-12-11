import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Inbox, Ticket, Users } from "lucide-react";
import type { AdminOverviewCounts, DistributionItem } from "@crm/contracts";
import { AnimatedNumber } from "@/components/animated-number";
import { PriorityBadge, StatusBadge } from "@/components/badges";
import { PriorityBars, StatusDonut, type ChartDatum } from "@/components/dashboard-charts";
import { DashboardHero } from "@/components/dashboard-hero";
import { EmptyState } from "@/components/empty-state";

import { getAdminOverview, listAdminTickets } from "@/lib/admin";
import { requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { ticketChannelLabel } from "@/lib/ticket-options";

export const metadata: Metadata = { title: "Admin dashboard" };

const STATUS_COLORS: Record<string, string> = {
  OPEN: "#36415a",
  IN_PROGRESS: "#b7d894",
  WAITING_FOR_CUSTOMER: "#7e9a64",
  RESOLVED: "#a3c97c",
  CLOSED: "#c9d1c3",
};

const PRIORITY_COLORS: Record<string, string> = {
  LOW: "#cbd8c0",
  NORMAL: "#b7d894",
  HIGH: "#6c7c97",
  URGENT: "#202734",
};

function toChartData(items: DistributionItem[], colors: Record<string, string>): ChartDatum[] {
  return items.map((item) => ({
    name: item.label,
    value: item.count,
    color: colors[item.key] ?? "#c9d1c3",
  }));
}

function summaryCards(counts: AdminOverviewCounts) {
  return [
    { label: "Total tickets", value: counts.totalTickets, hint: "All time", icon: Ticket },
    { label: "Open tickets", value: counts.open, hint: "Awaiting action", icon: Inbox },
    { label: "Resolved tickets", value: counts.resolved, hint: "Solution delivered", icon: CheckCircle2 },
    { label: "Total agents", value: counts.totalAgents, hint: "Support team", icon: Users },
  ];
}

export default async function AdminDashboardPage() {
  const user = await requireUser();
  const [overview, recent] = await Promise.all([
    getAdminOverview(),
    listAdminTickets({ page: 1, limit: 5, sortBy: "createdAt", sortDir: "desc" }),
  ]);

  const statusData = toChartData(overview.statusDistribution, STATUS_COLORS);
  const priorityData = toChartData(overview.priorityDistribution, PRIORITY_COLORS);
  const hasTickets = overview.counts.totalTickets > 0;
  const greetingName = user.role === "ADMIN" ? "Admin" : user.name.split(" ")[0] || "Admin";
  const today = formatDate(new Date().toISOString());

  return (
    <div className="page admin-dashboard">
      <DashboardHero
        eyebrow="Administration"
        greeting={`Welcome back, ${greetingName}`}
        title="Admin Dashboard"
        subtitle="Manage your support operations and monitor team performance."
        date={today}
      />

      <div className="admin-summary-grid admin-summary-grid--four">
        {summaryCards(overview.counts).map(({ label, value, hint, icon: Icon }) => (
          <article className="stat-card admin-stat-card" data-reveal key={label}>
            <div className="stat-top">
              <span className="stat-label">{label}</span>
              <span className="stat-icon" aria-hidden="true"><Icon size={18} /></span>
            </div>
            <span className="stat-value"><AnimatedNumber value={value} /></span>
            <span className="stat-hint">{hint}</span>
          </article>
        ))}
      </div>

      <div className="admin-analytics-grid">
        <section className="panel admin-analytics-panel" aria-labelledby="admin-status-title" data-reveal>
          <div className="panel-header">
            <h2 className="panel-title" id="admin-status-title">Ticket status distribution</h2>
            <span className="badge badge--neutral">{overview.counts.totalTickets} total</span>
          </div>
          {hasTickets ? (
            <StatusDonut data={statusData} total={overview.counts.totalTickets} />
          ) : (
            <EmptyState icon="0" title="No ticket data yet">Status distribution appears once tickets exist.</EmptyState>
          )}
        </section>

        <section className="panel admin-analytics-panel" aria-labelledby="admin-priority-title" data-reveal>
          <div className="panel-header">
            <h2 className="panel-title" id="admin-priority-title">Ticket priority mix</h2>
          </div>
          {hasTickets ? (
            <PriorityBars data={priorityData} />
          ) : (
            <EmptyState icon="0" title="No ticket data yet">Priority mix appears once tickets exist.</EmptyState>
          )}
        </section>

        <section className="panel admin-analytics-panel admin-recent-panel" aria-labelledby="admin-recent-title" data-reveal>
          <div className="panel-header">
            <h2 className="panel-title" id="admin-recent-title">Recent tickets</h2>
            <Link className="small" href="/admin/tickets">View all</Link>
          </div>
          {recent.items.length === 0 ? (
            <EmptyState icon="T" title="No tickets yet">New tickets appear here when customers create them.</EmptyState>
          ) : (
            <ul className="ticket-list admin-recent-list">
              {recent.items.map((ticket) => (
                <li className="ticket-row" key={ticket.id}>
                  <div className="ticket-main">
                    <Link className="ticket-subject" href={`/admin/tickets/${ticket.id}`}>
                      {ticket.subject}
                    </Link>
                    <div className="ticket-meta">
                      <span>{ticket.customer?.name ?? "Customer"}</span>
                      <span>{ticketChannelLabel(ticket.channel)}</span>
                      <span>{formatDate(ticket.createdAt)}</span>
                    </div>
                  </div>
                  <div className="ticket-badges">
                    <PriorityBadge priority={ticket.priority} />
                    <StatusBadge status={ticket.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}



