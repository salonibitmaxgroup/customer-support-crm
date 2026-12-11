import type { Metadata } from "next";
import Link from "next/link";
import type { TeamListQuery } from "@crm/contracts";
import { CreateTeamForm } from "@/components/admin/team-forms";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { listTeams } from "@/lib/admin";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Teams" };

const PAGE_SIZE = 20;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function buildHref(query: TeamListQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.search) params.set("search", query.search);
  if (page > 1) params.set("page", String(page));
  const value = params.toString();
  return value.length > 0 ? `/admin/teams?${value}` : "/admin/teams";
}

export default async function AdminTeamsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const search = firstValue(params.search)?.trim() ?? "";
  const statusParam = firstValue(params.status);
  const pageParam = Number.parseInt(firstValue(params.page) ?? "1", 10);
  const query: TeamListQuery = {
    page: Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1,
    limit: PAGE_SIZE,
  };
  if (statusParam === "ACTIVE" || statusParam === "INACTIVE") query.status = statusParam;
  if (search) query.search = search.slice(0, 200);
  const teams = await listTeams(query);

  return (
    <div className="page">
      <PageHeader eyebrow="Administration" title="Teams" description="Group agents into support teams and track their workload." />

      <div className="admin-grid admin-grid--sidebar">
        <section className="panel" aria-labelledby="team-list-title" data-reveal>
          <div className="panel-header">
            <h2 className="panel-title" id="team-list-title">Teams</h2>
            <span className="badge badge--neutral">{teams.total}</span>
          </div>

          <form className="filters filters--compact" action="/admin/teams" method="get">
            <div className="field">
              <label className="label" htmlFor="team-search">Search</label>
              <input id="team-search" className="input" type="search" name="search" defaultValue={query.search ?? ""} maxLength={200} />
            </div>
            <div className="field">
              <label className="label" htmlFor="team-status">Status</label>
              <select id="team-status" className="select" name="status" defaultValue={query.status ?? ""}>
                <option value="">All</option>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </select>
            </div>
            <div className="filters-actions">
              <button className="btn btn--primary btn--sm" type="submit">Apply</button>
              <Link className="btn btn--ghost btn--sm" href="/admin/teams">Clear</Link>
            </div>
          </form>

          {teams.items.length === 0 ? (
            <EmptyState icon="T" title={query.search || query.status ? "No teams match your filters" : "No teams yet"}>
              Create a team to route tickets to a group of agents.
            </EmptyState>
          ) : (
            <ul className="team-list">
              {teams.items.map((team) => (
                <li className="team-row" key={team.id}>
                  <div>
                    <Link className="team-name" href={`/admin/teams/${team.id}`}>{team.name}</Link>
                    <p className="muted small">
                      {team.memberCount} {team.memberCount === 1 ? "member" : "members"} · {team.openTickets} open tickets · {team.status === "ACTIVE" ? "Active" : "Inactive"}
                    </p>
                  </div>
                  <span className="muted small">{formatDate(team.updatedAt)}</span>
                </li>
              ))}
            </ul>
          )}
          <Pagination page={teams.page} totalPages={teams.totalPages} buildHref={(page) => buildHref(query, page)} />
        </section>

        <section className="panel form-panel" aria-labelledby="team-create-title" data-reveal>
          <div className="panel-header"><h2 className="panel-title" id="team-create-title">Create team</h2></div>
          <CreateTeamForm />
        </section>
      </div>
    </div>
  );
}
