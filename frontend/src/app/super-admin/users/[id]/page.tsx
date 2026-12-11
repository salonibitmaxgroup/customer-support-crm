import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { UserStatusBadge } from "@/components/badges";
import { PageHeader } from "@/components/page-header";
import { RoleBadge } from "@/components/role-badge";
import { ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { getPlatformUser } from "@/lib/platform";

export const metadata: Metadata = {
  title: "User",
};

interface UserDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function UserDetailPage({ params }: UserDetailPageProps) {
  const { id } = await params;

  const { user } = await getPlatformUser(id).catch((error: unknown) => {
    if (error instanceof ApiError && error.statusCode === 404) notFound();
    throw error;
  });

  return (
    <div className="page">
      <div data-reveal>
        <Link className="back-link" href="/super-admin/users">
          <ArrowLeft size={14} aria-hidden="true" /> Back to users
        </Link>
      </div>

      <PageHeader
        eyebrow="Platform user"
        title={user.name}
        description={user.email}
        actions={
          <>
            <RoleBadge role={user.role} />
            <UserStatusBadge status={user.status} />
          </>
        }
      />

      <div className="detail-layout">
        <div className="stack">
          <section className="panel" aria-labelledby="user-summary-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="user-summary-title">Account</h2>
            </div>
            <dl className="meta-list">
              <div className="meta-item">
                <dt className="meta-label">User id</dt>
                <dd className="meta-value mono">{user.id}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Name</dt>
                <dd className="meta-value">{user.name}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Email</dt>
                <dd className="meta-value">{user.email}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Role</dt>
                <dd className="meta-value"><RoleBadge role={user.role} /></dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Status</dt>
                <dd className="meta-value"><UserStatusBadge status={user.status} /></dd>
              </div>
            </dl>
          </section>
        </div>

        <div className="stack">
          <section className="panel" aria-labelledby="user-company-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="user-company-title">Company</h2>
            </div>
            {user.tenantId ? (
              <dl className="meta-list">
                <div className="meta-item">
                  <dt className="meta-label">Name</dt>
                  <dd className="meta-value">
                    <Link href={`/super-admin/companies/${user.tenantId}`}>{user.tenantName}</Link>
                  </dd>
                </div>
                <div className="meta-item">
                  <dt className="meta-label">Slug</dt>
                  <dd className="meta-value mono">{user.tenantSlug}</dd>
                </div>
                <div className="meta-item">
                  <dt className="meta-label">Tenant id</dt>
                  <dd className="meta-value mono">{user.tenantId}</dd>
                </div>
              </dl>
            ) : (
              <p className="muted small">
                This is a platform-level account. It does not belong to a company.
              </p>
            )}
          </section>

          <section className="panel" aria-labelledby="user-dates-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="user-dates-title">Dates</h2>
            </div>
            <dl className="meta-list">
              <div className="meta-item">
                <dt className="meta-label">Created</dt>
                <dd className="meta-value">{formatDateTime(user.createdAt)}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Updated</dt>
                <dd className="meta-value">{formatDateTime(user.updatedAt)}</dd>
              </div>
            </dl>
          </section>

          <p className="muted small" data-reveal>
            User management is read-only here. Roles cannot be changed from this view,
            and credentials are never exposed.
          </p>
        </div>
      </div>
    </div>
  );
}