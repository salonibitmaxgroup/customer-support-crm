import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { UserStatusBadge } from "@/components/badges";
import { EditUserForm, ResetPasswordForm, UserStatusForm } from "@/components/admin/user-forms";
import { PageHeader } from "@/components/page-header";
import { ApiError } from "@/lib/api";
import { getAdminUser } from "@/lib/admin";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Manage user" };

const ROLE_LABELS: Record<string, string> = { ADMIN: "Admin", AGENT: "Agent", CUSTOMER: "Customer" };

export default async function AdminUserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getAdminUser(id).catch((error: unknown) => {
    if (error instanceof ApiError && error.statusCode === 404) notFound();
    throw error;
  });

  return (
    <div className="page">
      <div data-reveal>
        <Link className="back-link" href="/admin/users"><ArrowLeft size={14} aria-hidden="true" /> Back to users</Link>
      </div>
      <PageHeader eyebrow="User" title={user.name} description={user.email} />
      <div className="detail-layout">
        <div className="stack">
          <section className="panel" aria-labelledby="user-edit-title" data-reveal>
            <div className="panel-header"><h2 className="panel-title" id="user-edit-title">Edit user</h2></div>
            <EditUserForm user={user} />
          </section>
          <section className="panel" aria-labelledby="user-password-title" data-reveal>
            <div className="panel-header"><h2 className="panel-title" id="user-password-title">Reset password</h2></div>
            <ResetPasswordForm user={user} />
          </section>
        </div>
        <div className="stack">
          <section className="panel" aria-labelledby="user-details-title" data-reveal>
            <div className="panel-header"><h2 className="panel-title" id="user-details-title">Details</h2></div>
            <dl className="meta-list">
              <div className="meta-item"><dt className="meta-label">Role</dt><dd className="meta-value">{ROLE_LABELS[user.role] ?? user.role}</dd></div>
              <div className="meta-item"><dt className="meta-label">Status</dt><dd className="meta-value"><UserStatusBadge status={user.status} /></dd></div>
              <div className="meta-item"><dt className="meta-label">Created</dt><dd className="meta-value">{formatDateTime(user.createdAt)}</dd></div>
              <div className="meta-item"><dt className="meta-label">Updated</dt><dd className="meta-value">{formatDateTime(user.updatedAt)}</dd></div>
            </dl>
          </section>
          <section className="panel" aria-labelledby="user-status-title" data-reveal>
            <div className="panel-header"><h2 className="panel-title" id="user-status-title">Account access</h2></div>
            <p className="muted small">You cannot remove your own admin access or deactivate the last active admin.</p>
            <UserStatusForm user={user} />
          </section>
        </div>
      </div>
    </div>
  );
}
