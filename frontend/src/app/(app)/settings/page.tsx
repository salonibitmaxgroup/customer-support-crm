import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = {
  title: "Settings",
};

export default function SettingsPage() {
  return (
    <div className="page">
      <PageHeader eyebrow="Workspace" title="Settings" description="Workspace, team and account configuration." />

      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Email notifications</h2>
        </div>
        <p className="muted small">
          Configure the email provider (SMTP or Google Gmail) and choose which ticket
          events send email.
        </p>
        <div className="form-actions">
          <Link className="btn btn--primary" href="/settings/email">
            Open email settings
          </Link>
        </div>
      </div>
    </div>
  );
}

