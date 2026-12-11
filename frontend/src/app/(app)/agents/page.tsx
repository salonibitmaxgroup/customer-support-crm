import type { Metadata } from "next";
import Link from "next/link";
import type { AgentListQuery } from "@crm/contracts";
import { AdminRequired } from "@/components/admin-required";
import { UserStatusBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { TenantRequired } from "@/components/tenant-required";
import { listAgents } from "@/lib/agents";
import { requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { isUserStatus, USER_STATUS_OPTIONS } from "@/lib/user-options";

export const metadata: Metadata = {
  title: "Agents",
};

const PAGE_SIZE = 20;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function buildHref(query: AgentListQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.search) params.set("search", query.search);
  if (page > 1) params.set("page", String(page));
  const queryString = params.toString();
  return queryString.length > 0 ? `/agents?${queryString}` : "/agents";
}

interface AgentsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AgentsPage({ searchParams }: AgentsPageProps) {
  const user = await requireUser();

  if (user.role === "SUPER_ADMIN") {
    return <TenantRequired />;
  }
  if (user.role !== "ADMIN") {
    return (
      <AdminRequired
        title="Agents"
        description="Support team members, workload and assignment overview."
      />
    );
  }

  const params = await searchParams;
  const statusParam = firstValue(params.status);
  const searchParam = firstValue(params.search)?.trim() ?? "";
  const pageParam = Number.parseInt(firstValue(params.page) ?? "1", 10);

  const query: AgentListQuery = {
    page: Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1,
    limit: PAGE_SIZE,
  };
  if (statusParam && isUserStatus(statusParam)) query.status = statusParam;
  if (searchParam) query.search = searchParam.slice(0, 200);

  const agents = await listAgents(query);
  const hasFilters = Boolean(query.status || query.search);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Team"
        title="Agents"
        description="Manage the support agents of your company."
        actions={
          <Link className="btn btn--primary" href="/agents/new">
            Add agent
          </Link>
        }
      />

      <form className="filters" action="/agents" method="get" data-reveal>
        <div className="field">
          <label className="label" htmlFor="search">
            Search
          </label>
          <input
            id="search"
            className="input"
            type="search"
            name="search"
            placeholder="Name or email"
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
            {USER_STATUS_OPTIONS.map((option) => (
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
            <Link className="btn btn--ghost" href="/agents">
              Clear
            </Link>
          ) : null}
        </div>
      </form>

      <div className="panel-header list-summary" data-reveal>
        <p className="muted small">
          {agents.total} {agents.total === 1 ? "agent" : "agents"}
          {hasFilters ? " match your filters" : ""}
        </p>
      </div>

      {agents.items.length === 0 ? (
        <div className="panel" data-reveal>
          {hasFilters ? (
            <EmptyState icon="?" title="No agents match your filters">
              <Link href="/agents">Clear the filters</Link> to see every agent.
            </EmptyState>
          ) : (
            <EmptyState icon="A" title="No agents yet">
              Add your first agent from the <Link href="/agents/new">new agent</Link> page.
            </EmptyState>
          )}
        </div>
      ) : (
        <div className="panel table-panel" data-reveal>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Status</th>
                  <th scope="col">Created</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {agents.items.map((agent) => (
                  <tr key={agent.id} data-reveal-row>
                    <td>
                      <Link href={`/agents/${agent.id}`}>{agent.name}</Link>
                    </td>
                    <td className="muted">{agent.email}</td>
                    <td>
                      <UserStatusBadge status={agent.status} />
                    </td>
                    <td className="muted">{formatDate(agent.createdAt)}</td>
                    <td className="table-actions">
                      <Link className="btn btn--ghost btn--sm" href={`/agents/${agent.id}`}>
                        Manage
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Pagination
        page={agents.page}
        totalPages={agents.totalPages}
        buildHref={(page) => buildHref(query, page)}
      />
    </div>
  );
}