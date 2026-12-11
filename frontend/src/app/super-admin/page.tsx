import type { Metadata } from "next";
import Link from "next/link";
import {
  Ban,
  Building2,
  CheckCheck,
  CheckCircle2,
  CircleDot,
  Headphones,
  ShieldCheck,
  Ticket,
  UserCog,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { DashboardHero } from "@/components/dashboard-hero";
import { requireUser } from "@/lib/auth";
import { getPlatformStats } from "@/lib/platform";

export const metadata: Metadata = {
  title: "Platform overview",
};

function Stat({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  hint: string;
}) {
  return (
    <article className="stat-card" data-reveal>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        <span className="stat-icon" aria-hidden="true">
          <Icon size={18} />
        </span>
      </div>
      <span className="stat-value">{value}</span>
      <span className="stat-hint">{hint}</span>
    </article>
  );
}

export default async function SuperAdminDashboardPage() {
  const user = await requireUser();
  const stats = await getPlatformStats();
  const firstName = user.name.split(" ")[0] || user.name;

  return (
    <div className="page">
      <DashboardHero
        eyebrow="Platform administration"
        greeting={`Welcome back, ${firstName}`}
        title="Platform Dashboard"
        subtitle="Monitor companies, administrators, users, and platform activity."
        actions={
          <>
            <Link className="btn btn--primary" href="/super-admin/companies/new">
              Create company
            </Link>
            <Link className="btn btn--on-dark" href="/super-admin/administrators/new">
              Add administrator
            </Link>
          </>
        }
      />

      <section className="sa-section">
        <div className="sa-section-head">
          <h2 className="sa-section-title">Companies</h2>
          <Link className="small" href="/super-admin/companies">
            Manage companies
          </Link>
        </div>
        <div className="stat-grid">
          <Stat
            icon={Building2}
            label="Total companies"
            value={stats.companies.total}
            hint="Every tenant on the platform"
          />
          <Stat
            icon={CheckCircle2}
            label="Active companies"
            value={stats.companies.active}
            hint="Can sign in and use the CRM"
          />
          <Stat
            icon={Ban}
            label="Suspended companies"
            value={stats.companies.suspended}
            hint="Access blocked, data retained"
          />
        </div>
      </section>

      <section className="sa-section">
        <div className="sa-section-head">
          <h2 className="sa-section-title">People</h2>
          <Link className="small" href="/super-admin/users">
            View all users
          </Link>
        </div>
        <div className="stat-grid">
          <Stat
            icon={Users}
            label="Total users"
            value={stats.users.total}
            hint="Across every company"
          />
          <Stat
            icon={UserCog}
            label="Company administrators"
            value={stats.users.administrators}
            hint="ADMIN role"
          />
          <Stat
            icon={Headphones}
            label="Agents"
            value={stats.users.agents}
            hint="Support team members"
          />
          <Stat
            icon={UserRound}
            label="Customers"
            value={stats.users.customers}
            hint="Customer accounts"
          />
          <Stat
            icon={ShieldCheck}
            label="Super admins"
            value={stats.users.superAdmins}
            hint="Platform-level accounts"
          />
        </div>
      </section>

      <section className="sa-section">
        <div className="sa-section-head">
          <h2 className="sa-section-title">Tickets</h2>
        </div>
        <div className="stat-grid">
          <Stat
            icon={Ticket}
            label="Total tickets"
            value={stats.tickets.total}
            hint="Every ticket on the platform"
          />
          <Stat
            icon={CircleDot}
            label="Open tickets"
            value={stats.tickets.open}
            hint="Not resolved or closed"
          />
          <Stat
            icon={CheckCheck}
            label="Resolved tickets"
            value={stats.tickets.resolved}
            hint="Marked resolved"
          />
        </div>
      </section>
    </div>
  );
}

