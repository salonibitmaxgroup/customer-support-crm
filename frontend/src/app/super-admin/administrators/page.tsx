import type { Metadata } from "next";
import Link from "next/link";
import type { AdministratorListQuery } from "@crm/contracts";
import { UserStatusBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { formatDate } from "@/lib/format";
import { listPlatformAdministrators, listPlatformTenants } from "@/lib/platform";

export const metadata: Metadata = {
  title: "Administrators",
};

const PAGE_SIZE = 20;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function buildHref(query: AdministratorListQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.tenantId) params.set("tenantId", query.tenantId);
  if (query.status) params.set("status", query.status);
  if (query.search) params.set("search", query.search);
  if (page > 1) params.set("page", String(page));
  const queryString = params.toString();
  return queryString.length > 0
    ? `/super-admin/administrators?${queryString}`
    : "/super-admin/administrators";
}

interface AdministratorsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdministratorsPage({ searchParams }: AdministratorsPageProps) {
  const params = await searchParams;
  const searchParam = firstValue(params.search)?.trim() ?? "";
  const statusParam = firstValue(params.status);
  const tenantIdParam = firstValue(params.tenantId);
  const pageParam = Number.parseInt(firstValue(params.page) ?? "1", 10);

  const query: AdministratorListQuery = {
    page: Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1,
    limit: PAGE_SIZE,
  };
  if (searchParam) query.search = searchParam.slice(0, 200);
  if (statusParam === "ACTIVE" || statusParam === "SUSPENDED") query.status = statusParam;
  if (tenantIdParam) query.tenantId = tenantIdParam;

  const [administrators, companies] = await Promise.all([
    listPlatformAdministrators(query),
    listPlatformTenants({ limit: 100 }),
  ]);
  const hasFilters = Boolean(query.search || query.status || query.tenantId);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Platform"
        title="Administrators"
        description="Company administrators across every tenant."
        actions={
          <Link className="btn btn--primary" href="/super-admin/administrators/new">
            New administrator
          </Link>
        }
      />

      <form className="filters" action="/super-admin/administrators" method="get" data-reveal>
        <div className="field">
          <label className="label" htmlFor="search">Search</label>
          <input id="search" className="input" type="search" name="search"
            placeholder="Name, email or company" maxLength={200} defaultValue={query.search ?? ""} />
        </div>
        <div className="field">
          <label className="label" htmlFor="tenantId">Company</label>
          <select id="tenantId" className="select" name="tenantId" defaultValue={query.tenantId ?? ""}>
            <option value="">All companies</option>
            {companies.items.map((company) => (
              <option key={company.id} value={company.id}>{company.name}</option>
            ))}
          </select>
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
            <Link className="btn btn--ghost" href="/super-admin/administrators">Clear</Link>
          ) : null}
        </div>
      </form>

      <div className="panel-header list-summary" data-reveal>
        <p className="muted small">
          {administrators.total} {administrators.total === 1 ? "administrator" : "administrators"}
          {hasFilters ? " match your filters" : ""}
        </p>
      </div>

      {administrators.items.length === 0 ? (
        <div className="panel" data-reveal>
          {hasFilters ? (
            <EmptyState icon="?" title="No administrators match your filters">
              <Link href="/super-admin/administrators">Clear the filters</Link> to see everyone.
            </EmptyState>
          ) : (
            <EmptyState icon="A" title="No company administrators yet">
              Create one from the{" "}
              <Link href="/super-admin/administrators/new">new administrator</Link> page.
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
                  <th scope="col">Company</th>
                  <th scope="col">Status</th>
                  <th scope="col">Created</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {administrators.items.map((admin) => (
                  <tr key={admin.id} data-reveal-row>
                    <td><Link href={`/super-admin/administrators/${admin.id}`}>{admin.name}</Link></td>
                    <td className="muted">{admin.email}</td>
                    <td>
                      {admin.tenantId ? (
                        <Link href={`/super-admin/companies/${admin.tenantId}`}>{admin.tenantName}</Link>
                      ) : (
                        <span className="muted">No company</span>
                      )}
                    </td>
                    <td><UserStatusBadge status={admin.status} /></td>
                    <td className="muted">{formatDate(admin.createdAt)}</td>
                    <td className="table-actions">
                      <Link className="btn btn--ghost btn--sm" href={`/super-admin/administrators/${admin.id}`}>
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

      <Pagination page={administrators.page} totalPages={administrators.totalPages}
        buildHref={(page) => buildHref(query, page)} />
    </div>
  );
}