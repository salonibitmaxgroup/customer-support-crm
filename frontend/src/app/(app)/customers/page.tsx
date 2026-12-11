import type { Metadata } from "next";
import Link from "next/link";
import type { CustomerListQuery } from "@crm/contracts";
import { AdminRequired } from "@/components/admin-required";
import { UserStatusBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { TenantRequired } from "@/components/tenant-required";
import { requireUser } from "@/lib/auth";
import { listCustomers } from "@/lib/customers";
import { formatDate } from "@/lib/format";
import { isUserStatus, USER_STATUS_OPTIONS } from "@/lib/user-options";

export const metadata: Metadata = {
  title: "Customers",
};

const PAGE_SIZE = 20;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function buildHref(query: CustomerListQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.search) params.set("search", query.search);
  if (page > 1) params.set("page", String(page));
  const queryString = params.toString();
  return queryString.length > 0 ? `/customers?${queryString}` : "/customers";
}

interface CustomersPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function CustomersPage({ searchParams }: CustomersPageProps) {
  const user = await requireUser();

  if (user.role === "SUPER_ADMIN") {
    return <TenantRequired />;
  }
  if (user.role !== "ADMIN") {
    return (
      <AdminRequired
        title="Customers"
        description="Customer accounts, contact details and ticket history."
      />
    );
  }

  const params = await searchParams;
  const statusParam = firstValue(params.status);
  const searchParam = firstValue(params.search)?.trim() ?? "";
  const pageParam = Number.parseInt(firstValue(params.page) ?? "1", 10);

  const query: CustomerListQuery = {
    page: Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1,
    limit: PAGE_SIZE,
  };
  if (statusParam && isUserStatus(statusParam)) query.status = statusParam;
  if (searchParam) query.search = searchParam.slice(0, 200);

  const customers = await listCustomers(query);
  const hasFilters = Boolean(query.status || query.search);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Directory"
        title="Customers"
        description="Manage the customer accounts of your company."
        actions={
          <Link className="btn btn--primary" href="/customers/new">
            Add customer
          </Link>
        }
      />

      <form className="filters" action="/customers" method="get" data-reveal>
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
            <Link className="btn btn--ghost" href="/customers">
              Clear
            </Link>
          ) : null}
        </div>
      </form>

      <div className="panel-header list-summary" data-reveal>
        <p className="muted small">
          {customers.total} {customers.total === 1 ? "customer" : "customers"}
          {hasFilters ? " match your filters" : ""}
        </p>
      </div>

      {customers.items.length === 0 ? (
        <div className="panel" data-reveal>
          {hasFilters ? (
            <EmptyState icon="?" title="No customers match your filters">
              <Link href="/customers">Clear the filters</Link> to see every customer.
            </EmptyState>
          ) : (
            <EmptyState icon="C" title="No customers yet">
              Add your first customer from the <Link href="/customers/new">new customer</Link> page.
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
                {customers.items.map((customer) => (
                  <tr key={customer.id} data-reveal-row>
                    <td>
                      <Link href={`/customers/${customer.id}`}>{customer.name}</Link>
                    </td>
                    <td className="muted">{customer.email}</td>
                    <td>
                      <UserStatusBadge status={customer.status} />
                    </td>
                    <td className="muted">{formatDate(customer.createdAt)}</td>
                    <td className="table-actions">
                      <Link className="btn btn--ghost btn--sm" href={`/customers/${customer.id}`}>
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
        page={customers.page}
        totalPages={customers.totalPages}
        buildHref={(page) => buildHref(query, page)}
      />
    </div>
  );
}