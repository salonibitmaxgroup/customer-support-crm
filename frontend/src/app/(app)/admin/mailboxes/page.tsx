import type { Metadata } from "next";
import Link from "next/link";
import { Mail, ShieldCheck } from "lucide-react";
import { MailboxTestForm, MailboxToggleForm } from "@/components/admin/mailbox-actions";
import { PageHeader } from "@/components/page-header";
import { getAdminMailbox } from "@/lib/admin";

export const metadata: Metadata = { title: "Mailboxes" };

function StatusItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="email-status-item">
      <span className="email-status-label">{label}</span>
      <span className="email-status-value">{value}</span>
    </div>
  );
}

export default async function AdminMailboxesPage() {
  const mailbox = await getAdminMailbox();
  const { config } = mailbox;
  const smtp = config.smtp;
  const google = config.google;
  const configured = Boolean(smtp?.configured) || Boolean(google?.connected);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Administration"
        title="Mailboxes"
        description="Connection status for the mailbox that sends and receives support email."
        actions={<Link className="btn btn--ghost" href="/settings/email">Email settings</Link>}
      />

      <div className="admin-grid admin-grid--sidebar">
        <section className="panel email-panel" aria-labelledby="mailbox-status-title" data-reveal>
          <div className="panel-header">
            <h2 className="panel-title" id="mailbox-status-title">Connected mailbox</h2>
            <span className={`email-pill ${configured ? "email-pill--sage" : "email-pill--muted"}`}>
              {configured ? "Configured" : "Not configured"}
            </span>
          </div>
          <div className="email-status-grid">
            <StatusItem label="Provider" value={config.provider} />
            <StatusItem label="Mailbox enabled" value={mailbox.enabled ? "Yes" : "No"} />
            <StatusItem label="Sender email" value={smtp?.fromEmail ?? google?.email ?? "Not configured"} />
            <StatusItem label="Sender name" value={smtp?.fromName ?? "Not configured"} />
            <StatusItem label="SMTP host" value={smtp?.host ?? "Not configured"} />
            <StatusItem label="SMTP port" value={String(smtp?.port ?? 587)} />
            <StatusItem label="TLS" value={smtp?.secure ? "Implicit TLS" : smtp?.requireTLS ? "STARTTLS required" : "STARTTLS when available"} />
            <StatusItem label="SMTP credentials" value={smtp?.hasPassword ? "Configured" : "Missing"} />
            <StatusItem label="Google mailbox" value={google?.email ?? "Not connected"} />
            <StatusItem label="Google status" value={google?.connected ? "Connected" : "Disconnected"} />
            <StatusItem label="Encryption" value={config.encryptionConfigured ? "Configured" : "Not configured"} />
            <StatusItem label="Notifications" value={Object.values(config.notifications).filter(Boolean).length + " of " + Object.keys(config.notifications).length + " enabled"} />
          </div>

          <div className="email-callout" role="status">
            <strong>Secrets are never shown.</strong>
            <p>Passwords, app passwords, and OAuth tokens stay encrypted on the server. To change SMTP or Gmail credentials, use the email settings page or ask your system administrator.</p>
          </div>

          <div className="inline-actions">
            <MailboxToggleForm enabled={mailbox.enabled} />
            <MailboxTestForm />
          </div>
        </section>

        <section className="panel" aria-labelledby="mailbox-help-title" data-reveal>
          <div className="panel-header">
            <h2 className="panel-title" id="mailbox-help-title">Mailbox configuration</h2>
            <Mail size={16} aria-hidden="true" />
          </div>
          <ul className="plain-list">
            <li><ShieldCheck size={15} aria-hidden="true" /> One mailbox configuration per company.</li>
            <li>SMTP settings come from the backend environment.</li>
            <li>Gmail uses the Google OAuth flow on the email settings page.</li>
            <li>Disabling a mailbox stops outbound support email for this company.</li>
            <li>Inbound email becomes a ticket with the Email channel.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
