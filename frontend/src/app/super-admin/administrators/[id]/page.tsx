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
import { AdministratorStatusForm } from "./administrator-status-form";

export const metadata: Metadata = {
  title: "Administrator",
};

interface AdministratorDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function AdministratorDetailPage({ params }: AdministratorDetailPageProps) {
  const { id } = await params;

  const { user } = await getPlatformUser(id).catch((error: unknown) => {
    if (error instanceof ApiError && error.statusCode === 404) notFound();
    throw error;
  });

  if (user.role !== "ADMIN") notFound();

  return (
    <div className="page">
      <div data-reveal>
        <Link className="back-link" href="/super-admin/administrators">
          <ArrowLeft size={14} aria-hidden="true" /> Back to administrators
        </Link>
      </div>

      <PageHeader
        eyebrow="Company administrator"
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
          <section className="panel" aria-labelledby="admin-access-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="admin-access-title">Account access</h2>
            </div>
            <AdministratorStatusForm administrator={user} />
          </section>
        </div>

        <div className="stack">
          <section className="panel" aria-labelledby="admin-details-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="admin-details-title">Details</h2>
            </div>
            <dl className="meta-list">
              <div className="meta-item">
                <dt className="meta-label">User id</dt>
                <dd className="meta-value mono">{user.id}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Role</dt>
                <dd className="meta-value"><RoleBadge role={user.role} /></dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Status</dt>
                <dd className="meta-value"><UserStatusBadge status={user.status} /></dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Company</dt>
                <dd className="meta-value">
                  {user.tenantId ? (
                    <Link href={`/super-admin/companies/${user.tenantId}`}>{user.tenantName}</Link>
                  ) : (
                    "No company"
                  )}
                </dd>
              </div>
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
        </div>
      </div>
    </div>
  );
}