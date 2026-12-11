import type { Metadata } from "next";
import Link from "next/link";
import { AdminRequired } from "@/components/admin-required";
import { TenantRequired } from "@/components/tenant-required";
import { requireUser } from "@/lib/auth";
import { getEmailConfiguration } from "@/lib/email";
import { EmailForms } from "./email-forms";

export const metadata: Metadata = {
  title: "Email settings",
};

interface EmailSettingsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function EmailSettingsPage({ searchParams }: EmailSettingsPageProps) {
  const user = await requireUser();

  if (user.role === "SUPER_ADMIN") {
    return <TenantRequired />;
  }
  if (user.role !== "ADMIN") {
    return (
      <AdminRequired
        title="Email settings"
        description="Configure the email provider for customer notifications."
      />
    );
  }

  const params = await searchParams;
  const googleResult = typeof params.google === "string" ? params.google : undefined;
  const config = await getEmailConfiguration().catch(() => null);

  return (
    <div className="page email-page">
      <div>
        <Link className="small" href="/settings">
          Back to settings
        </Link>
      </div>

      <header className="email-hero">
        <p className="email-hero-eyebrow">Settings</p>
        <h1 className="email-hero-title">Email notifications</h1>
        <p className="email-hero-text">
          Configure the company mailbox, Gmail connection and notification
          preferences. Credentials never leave the server.
        </p>
      </header>

      {googleResult === "connected" ? (
        <div className="notice">
          <div>
            <strong>Google account connected.</strong>
            <p>Gmail is now the email provider for your company.</p>
          </div>
        </div>
      ) : null}
      {googleResult === "denied" || googleResult === "error" ? (
        <div className="notice">
          <div>
            <strong>Google connection was not completed.</strong>
            <p>Try connecting again from the panel below.</p>
          </div>
        </div>
      ) : null}

      {config === null ? (
        <div className="panel">
          <p className="muted small">Email settings could not be loaded right now.</p>
        </div>
      ) : (
        <EmailForms config={config} defaultTestEmail={user.email} />
      )}
    </div>
  );
}


