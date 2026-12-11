import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { UserStatusBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { getPlatformTenant, listPlatformAdministrators } from "@/lib/platform";
import { EditTenantForm } from "./edit-tenant-form";
import { TenantAccessPanel } from "./tenant-access-panel";

export const metadata: Metadata = {
  title: "Company",
};

interface CompanyDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function CompanyDetailPage({ params }: CompanyDetailPageProps) {
  const { id } = await params;

  const detail = await getPlatformTenant(id).catch((error: unknown) => {
    if (error instanceof ApiError && error.statusCode === 404) notFound();
    throw error;
  });

  const administrators = await listPlatformAdministrators({ tenantId: id, limit: 20 });
  const { tenant, counts } = detail;

  return (
    <div className="page">
      <div data-reveal>
        <Link className="back-link" href="/super-admin/companies">
          <ArrowLeft size={14} aria-hidden="true" /> Back to companies
        </Link>
      </div>

      <PageHeader
        eyebrow="Company"
        title={tenant.name}
        description={<span className="mono">{tenant.slug}</span>}
        actions={<UserStatusBadge status={tenant.status} />}
      />

      <div className="detail-layout">
        <div className="stack">
          <section className="panel" aria-labelledby="edit-company-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="edit-company-title">Company details</h2>
            </div>
            <EditTenantForm tenant={tenant} />
          </section>

          <section className="panel" aria-labelledby="company-admins-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="company-admins-title">Administrators</h2>
              <Link className="small" href="/super-admin/administrators">
                Manage all
              </Link>
            </div>

            {administrators.items.length === 0 ? (
              <EmptyState icon="A" title="No administrators yet">
                Add a company administrator from{" "}
                <Link href="/super-admin/administrators/new">Administrators</Link>.
              </EmptyState>
            ) : (
              <ul className="plain-list">
                {administrators.items.map((admin) => (
                  <li className="plain-list-row" key={admin.id} data-reveal-row>
                    <div className="plain-list-main">
                      <Link href={`/super-admin/administrators/${admin.id}`}>{admin.name}</Link>
                      <span className="muted small">{admin.email}</span>
                    </div>
                    <UserStatusBadge status={admin.status} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="stack">
          <section className="panel" aria-labelledby="company-meta-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="company-meta-title">Details</h2>
            </div>
            <dl className="meta-list">
              <div className="meta-item">
                <dt className="meta-label">Company id</dt>
                <dd className="meta-value mono">{tenant.id}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Slug</dt>
                <dd className="meta-value mono">{tenant.slug}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Status</dt>
                <dd className="meta-value"><UserStatusBadge status={tenant.status} /></dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Created</dt>
                <dd className="meta-value">{formatDateTime(tenant.createdAt)}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Updated</dt>
                <dd className="meta-value">{formatDateTime(tenant.updatedAt)}</dd>
              </div>
            </dl>
          </section>

          <section className="panel" aria-labelledby="workspace-counts-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="workspace-counts-title">Workspace</h2>
            </div>
            <dl className="meta-list">
              <div className="meta-item">
                <dt className="meta-label">Users</dt>
                <dd className="meta-value">{counts.users}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Administrators</dt>
                <dd className="meta-value">{counts.administrators}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Agents</dt>
                <dd className="meta-value">{counts.agents}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Customers</dt>
                <dd className="meta-value">{counts.customers}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Tickets</dt>
                <dd className="meta-value">{counts.tickets}</dd>
              </div>
            </dl>
          </section>

          <section className="panel" aria-labelledby="company-access-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="company-access-title">Access</h2>
            </div>
            <TenantAccessPanel tenant={tenant} />
          </section>
        </div>
      </div>
    </div>
  );
}