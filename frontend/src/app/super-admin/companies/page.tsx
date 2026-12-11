import type { Metadata } from "next";
import Link from "next/link";
import type { TenantListQuery } from "@crm/contracts";
import { UserStatusBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { formatDate } from "@/lib/format";
import { listPlatformTenants } from "@/lib/platform";

export const metadata: Metadata = {
  title: "Companies",
};

const PAGE_SIZE = 20;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function buildHref(query: TenantListQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.search) params.set("search", query.search);
  if (page > 1) params.set("page", String(page));
  const queryString = params.toString();
  return queryString.length > 0
    ? `/super-admin/companies?${queryString}`
    : "/super-admin/companies";
}

interface CompaniesPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function CompaniesPage({ searchParams }: CompaniesPageProps) {
  const params = await searchParams;
  const statusParam = firstValue(params.status);
  const searchParam = firstValue(params.search)?.trim() ?? "";
  const pageParam = Number.parseInt(firstValue(params.page) ?? "1", 10);

  const query: TenantListQuery = {
    page: Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1,
    limit: PAGE_SIZE,
  };
  if (statusParam === "ACTIVE" || statusParam === "SUSPENDED") query.status = statusParam;
  if (searchParam) query.search = searchParam.slice(0, 200);

  const companies = await listPlatformTenants(query);
  const hasFilters = Boolean(query.status || query.search);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Platform"
        title="Companies"
        description="Every tenant, its status and its workspace."
        actions={
          <Link className="btn btn--primary" href="/super-admin/companies/new">
            New company
          </Link>
        }
      />

      <form className="filters" action="/super-admin/companies" method="get" data-reveal>
        <div className="field">
          <label className="label" htmlFor="search">Search</label>
          <input id="search" className="input" type="search" name="search"
            placeholder="Company name or slug" maxLength={200} defaultValue={query.search ?? ""} />
        </div>
        <div className="field">
          <label className="label" htmlFor="status">Status</label>
          <select id="status" className="select" name="status" defaultValue={query.status ?? ""}>
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
        </div>
        <div className="filters-actions">
          <button className="btn btn--primary" type="submit">Apply</button>
          {hasFilters ? (
            <Link className="btn btn--ghost" href="/super-admin/companies">Clear</Link>
          ) : null}
        </div>
      </form>

      <div className="panel-header list-summary" data-reveal>
        <p className="muted small">
          {companies.total} {companies.total === 1 ? "company" : "companies"}
          {hasFilters ? " match your filters" : ""}
        </p>
      </div>

      {companies.items.length === 0 ? (
        <div className="panel" data-reveal>
          {hasFilters ? (
            <EmptyState icon="?" title="No companies match your filters">
              <Link href="/super-admin/companies">Clear the filters</Link> to see every company.
            </EmptyState>
          ) : (
            <EmptyState icon="C" title="No companies yet">
              Create the first company from the{" "}
              <Link href="/super-admin/companies/new">new company</Link> page.
            </EmptyState>
          )}
        </div>
      ) : (
        <div className="panel table-panel" data-reveal>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Company</th>
                  <th scope="col">Slug</th>
                  <th scope="col">Status</th>
                  <th scope="col">Created</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {companies.items.map((company) => (
                  <tr key={company.id} data-reveal-row>
                    <td><Link href={`/super-admin/companies/${company.id}`}>{company.name}</Link></td>
                    <td className="muted mono">{company.slug}</td>
                    <td><UserStatusBadge status={company.status} /></td>
                    <td className="muted">{formatDate(company.createdAt)}</td>
                    <td className="table-actions">
                      <Link className="btn btn--ghost btn--sm" href={`/super-admin/companies/${company.id}`}>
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

      <Pagination page={companies.page} totalPages={companies.totalPages}
        buildHref={(page) => buildHref(query, page)} />
    </div>
  );
}