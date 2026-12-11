import type { Metadata } from "next";
import Link from "next/link";
import type { AdminManageableRole, AdminUserListQuery } from "@crm/contracts";
import { UserStatusBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { listAdminUsers } from "@/lib/admin";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Users" };

const PAGE_SIZE = 20;
const ROLE_LABELS: Record<string, string> = { ADMIN: "Admin", AGENT: "Agent", CUSTOMER: "Customer" };

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function buildHref(query: AdminUserListQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.role) params.set("role", query.role);
  if (query.status) params.set("status", query.status);
  if (query.search) params.set("search", query.search);
  if (page > 1) params.set("page", String(page));
  const value = params.toString();
  return value.length > 0 ? `/admin/users?${value}` : "/admin/users";
}

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const search = firstValue(params.search)?.trim() ?? "";
  const roleParam = firstValue(params.role);
  const statusParam = firstValue(params.status);
  const pageParam = Number.parseInt(firstValue(params.page) ?? "1", 10);

  const query: AdminUserListQuery = {
    page: Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1,
    limit: PAGE_SIZE,
  };
  if (roleParam === "ADMIN" || roleParam === "AGENT" || roleParam === "CUSTOMER") {
    query.role = roleParam as AdminManageableRole;
  }
  if (statusParam === "ACTIVE" || statusParam === "SUSPENDED") query.status = statusParam;
  if (search) query.search = search.slice(0, 200);

  const users = await listAdminUsers(query);
  const hasFilters = Boolean(query.role || query.status || query.search);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Administration"
        title="Users"
        description="Manage the people in your company workspace."
        actions={<Link className="btn btn--primary" href="/admin/users/new">Create user</Link>}
      />

      <form className="filters" action="/admin/users" method="get" data-reveal>
        <div className="field">
          <label className="label" htmlFor="search">Search</label>
          <input id="search" className="input" type="search" name="search" placeholder="Name or email" maxLength={200} defaultValue={query.search ?? ""} />
        </div>
        <div className="field">
          <label className="label" htmlFor="role">Role</label>
          <select id="role" className="select" name="role" defaultValue={query.role ?? ""}>
            <option value="">All roles</option>
            <option value="ADMIN">Admin</option>
            <option value="AGENT">Agent</option>
            <option value="CUSTOMER">Customer</option>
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
          {hasFilters ? <Link className="btn btn--ghost" href="/admin/users">Clear</Link> : null}
        </div>
      </form>

      <p className="muted small list-summary">{users.total} {users.total === 1 ? "user" : "users"}{hasFilters ? " match your filters" : ""}</p>

      {users.items.length === 0 ? (
        <div className="panel" data-reveal>
          <EmptyState icon="U" title={hasFilters ? "No users match your filters" : "No users yet"}>
            {hasFilters ? <Link href="/admin/users">Clear the filters</Link> : <Link href="/admin/users/new">Create the first user</Link>}
          </EmptyState>
        </div>
      ) : (
        <div className="table-panel" data-reveal>
          <div className="table-wrap">
            <table className="table table--responsive table--users">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Role</th>
                  <th scope="col">Status</th>
                  <th scope="col">Created</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {users.items.map((user) => (
                  <tr key={user.id}>
                    <td data-label="Name"><span className="cell-strong">{user.name}</span></td>
                    <td data-label="Email"><span className="cell-truncate" title={user.email}>{user.email}</span></td>
                    <td data-label="Role"><span className="badge badge--neutral">{ROLE_LABELS[user.role] ?? user.role}</span></td>
                    <td data-label="Status"><UserStatusBadge status={user.status} /></td>
                    <td data-label="Created"><span className="nowrap">{formatDate(user.createdAt)}</span></td>
                    <td className="table-actions" data-label="Actions"><Link className="btn btn--ghost btn--sm" href={`/admin/users/${user.id}`}>Manage</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Pagination page={users.page} totalPages={users.totalPages} buildHref={(page) => buildHref(query, page)} />
    </div>
  );
}
