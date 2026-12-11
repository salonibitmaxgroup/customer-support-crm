import type { Metadata } from "next";
import Link from "next/link";
import type { PlatformAuditAction, PlatformAuditLogListQuery } from "@crm/contracts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { formatDateTime } from "@/lib/format";
import { listPlatformAuditLogs, listPlatformTenants } from "@/lib/platform";

export const metadata: Metadata = {
  title: "Audit logs",
};

const PAGE_SIZE = 25;

const ACTION_LABELS: Record<PlatformAuditAction, string> = {
  COMPANY_CREATED: "Company created",
  COMPANY_UPDATED: "Company updated",
  COMPANY_SUSPENDED: "Company suspended",
  COMPANY_REACTIVATED: "Company reactivated",
  COMPANY_ADMIN_CREATED: "Company admin created",
  COMPANY_ADMIN_ACTIVATED: "Company admin activated",
  COMPANY_ADMIN_DEACTIVATED: "Company admin deactivated",
  SUPER_ADMIN_CREATED: "Super Admin created",
  PLATFORM_SETTINGS_CHANGED: "Platform settings changed",
};

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function buildHref(query: PlatformAuditLogListQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.action) params.set("action", query.action);
  if (query.tenantId) params.set("tenantId", query.tenantId);
  if (page > 1) params.set("page", String(page));
  const queryString = params.toString();
  return queryString.length > 0
    ? `/super-admin/audit-logs?${queryString}`
    : "/super-admin/audit-logs";
}

interface AuditLogsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AuditLogsPage({ searchParams }: AuditLogsPageProps) {
  const params = await searchParams;
  const actionParam = firstValue(params.action);
  const tenantIdParam = firstValue(params.tenantId);
  const pageParam = Number.parseInt(firstValue(params.page) ?? "1", 10);

  const query: PlatformAuditLogListQuery = {
    page: Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1,
    limit: PAGE_SIZE,
  };
  if (actionParam && actionParam in ACTION_LABELS) {
    query.action = actionParam as PlatformAuditAction;
  }
  if (tenantIdParam) query.tenantId = tenantIdParam;

  const [logs, companies] = await Promise.all([
    listPlatformAuditLogs(query),
    listPlatformTenants({ limit: 100 }),
  ]);
  const hasFilters = Boolean(query.action || query.tenantId);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Platform"
        title="Audit logs"
        description="Immutable record of platform-level actions."
      />

      <form className="filters" action="/super-admin/audit-logs" method="get" data-reveal>
        <div className="field">
          <label className="label" htmlFor="action">Action</label>
          <select id="action" className="select" name="action" defaultValue={query.action ?? ""}>
            <option value="">All actions</option>
            {Object.entries(ACTION_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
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
        <div className="filters-actions">
          <button className="btn btn--primary" type="submit">Apply</button>
          {hasFilters ? (
            <Link className="btn btn--ghost" href="/super-admin/audit-logs">Clear</Link>
          ) : null}
        </div>
      </form>

      <div className="panel-header list-summary" data-reveal>
        <p className="muted small">
          {logs.total} {logs.total === 1 ? "event" : "events"}
          {hasFilters ? " match your filters" : ""}
        </p>
      </div>

      {logs.items.length === 0 ? (
        <div className="panel" data-reveal>
          <EmptyState icon="L" title="No audit events yet">
            Platform actions such as creating a company or administrator are
            recorded here.
          </EmptyState>
        </div>
      ) : (
        <div className="panel table-panel" data-reveal>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Actor</th>
                  <th scope="col">Action</th>
                  <th scope="col">Target</th>
                  <th scope="col">Company</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.items.map((log) => (
                  <tr key={log.id} data-reveal-row>
                    <td className="muted nowrap">{formatDateTime(log.createdAt)}</td>
                    <td>
                      {log.actor ? log.actor.name : "System"}
                      {log.actor ? <span className="muted small block">{log.actor.role}</span> : null}
                    </td>
                    <td><span className="badge badge--blue">{ACTION_LABELS[log.action]}</span></td>
                    <td className="mono small">{log.targetType}: {log.targetId}</td>
                    <td>
                      {log.tenantId ? (
                        <Link href={`/super-admin/companies/${log.tenantId}`}>{log.tenantName ?? log.tenantId}</Link>
                      ) : (
                        <span className="muted">Platform</span>
                      )}
                    </td>
                    <td className="muted small">{log.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Pagination page={logs.page} totalPages={logs.totalPages}
        buildHref={(page) => buildHref(query, page)} />
    </div>
  );
}