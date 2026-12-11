import type { Metadata } from "next";
import Link from "next/link";
import type { PlatformUserListQuery } from "@crm/contracts";
import { UserStatusBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { RoleBadge } from "@/components/role-badge";
import { formatDate } from "@/lib/format";
import { listPlatformTenants, listPlatformUsers } from "@/lib/platform";

export const metadata: Metadata = {
  title: "Platform users",
};

const PAGE_SIZE = 20;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function buildHref(query: PlatformUserListQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.role) params.set("role", query.role);
  if (query.tenantId) params.set("tenantId", query.tenantId);
  if (query.status) params.set("status", query.status);
  if (query.search) params.set("search", query.search);
  if (page > 1) params.set("page", String(page));
  const queryString = params.toString();
  return queryString.length > 0 ? `/super-admin/users?${queryString}` : "/super-admin/users";
}

const ROLES = ["SUPER_ADMIN", "ADMIN", "AGENT", "CUSTOMER"] as const;

interface UsersPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function UsersPage({ searchParams }: UsersPageProps) {
  const params = await searchParams;
  const searchParam = firstValue(params.search)?.trim() ?? "";
  const roleParam = firstValue(params.role);
  const statusParam = firstValue(params.status);
  const tenantIdParam = firstValue(params.tenantId);
  const pageParam = Number.parseInt(firstValue(params.page) ?? "1", 10);

  const query: PlatformUserListQuery = {
    page: Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1,
    limit: PAGE_SIZE,
  };
  if (searchParam) query.search = searchParam.slice(0, 200);
  if (roleParam && (ROLES as readonly string[]).includes(roleParam)) {
    query.role = roleParam as PlatformUserListQuery["role"];
  }
  if (statusParam === "ACTIVE" || statusParam === "SUSPENDED") query.status = statusParam;
  if (tenantIdParam) query.tenantId = tenantIdParam;

  const [users, companies] = await Promise.all([
    listPlatformUsers(query),
    listPlatformTenants({ limit: 100 }),
  ]);
  const hasFilters = Boolean(query.search || query.role || query.status || query.tenantId);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Platform"
        title="Users"
        description="Every account across the platform. This view is read-only."
      />

      <form className="filters" action="/super-admin/users" method="get" data-reveal>
        <div className="field">
          <label className="label" htmlFor="search">Search</label>
          <input id="search" className="input" type="search" name="search"
            placeholder="Name or email" maxLength={200} defaultValue={query.search ?? ""} />
        </div>
        <div className="field">
          <label className="label" htmlFor="role">Role</label>
          <select id="role" className="select" name="role" defaultValue={query.role ?? ""}>
            <option value="">All roles</option>
            <option value="SUPER_ADMIN">Super admin</option>
            <option value="ADMIN">Admin</option>
            <option value="AGENT">Agent</option>
            <option value="CUSTOMER">Customer</option>
          </select>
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
          {hasFilters ? <Link className="btn btn--ghost" href="/super-admin/users">Clear</Link> : null}
        </div>
      </form>

      <div className="panel-header list-summary" data-reveal>
        <p className="muted small">
          {users.total} {users.total === 1 ? "user" : "users"}
          {hasFilters ? " match your filters" : ""}
        </p>
      </div>

      {users.items.length === 0 ? (
        <div className="panel" data-reveal>
          <EmptyState icon="?" title="No users match your filters">
            <Link href="/super-admin/users">Clear the filters</Link> to see every account.
          </EmptyState>
        </div>
      ) : (
        <div className="panel table-panel" data-reveal>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Role</th>
                  <th scope="col">Company</th>
                  <th scope="col">Status</th>
                  <th scope="col">Created</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.items.map((user) => (
                  <tr key={user.id} data-reveal-row>
                    <td><Link href={`/super-admin/users/${user.id}`}>{user.name}</Link></td>
                    <td className="muted">{user.email}</td>
                    <td><RoleBadge role={user.role} /></td>
                    <td>
                      {user.tenantId ? (
                        <Link href={`/super-admin/companies/${user.tenantId}`}>{user.tenantName}</Link>
                      ) : (
                        <span className="muted">Platform</span>
                      )}
                    </td>
                    <td><UserStatusBadge status={user.status} /></td>
                    <td className="muted">{formatDate(user.createdAt)}</td>
                    <td className="table-actions">
                      <Link className="btn btn--ghost btn--sm" href={`/super-admin/users/${user.id}`}>
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Pagination page={users.page} totalPages={users.totalPages}
        buildHref={(page) => buildHref(query, page)} />
    </div>
  );
}