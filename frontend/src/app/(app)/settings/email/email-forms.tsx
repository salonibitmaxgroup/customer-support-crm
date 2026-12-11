"use client";

import { useActionState, useState } from "react";
import type { EmailConfigurationStatus } from "@crm/contracts";
import {
  connectGoogleAction,
  disconnectGoogleAction,
  saveNotificationsAction,
  saveSmtpAction,
  sendTestEmailAction,
  testConnectionAction,
  type EmailActionState,
} from "@/actions/email";

const initialState: EmailActionState = {};

function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

function Feedback({ state }: { state: EmailActionState }) {
  if (!state.error && !state.success) return null;
  return (
    <div className="email-feedback">
      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.success ? (
        <p className="form-success" role="status">
          {state.success}
        </p>
      ) : null}
      {state.details && state.details.length > 0 ? (
        <ul className="email-details">
          {state.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function StatusPill({ configured }: { configured: boolean }) {
  return (
    <span className={`email-pill ${configured ? "email-pill--sage" : "email-pill--muted"}`}>
      {configured ? "Configured" : "Not configured"}
    </span>
  );
}

function StatusItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="email-status-item">
      <span className="email-status-label">{label}</span>
      <span className="email-status-value">{value}</span>
    </div>
  );
}

export function EmailProviderStatus({ config }: { config: EmailConfigurationStatus }) {
  const smtp = config.smtp;
  const configured = Boolean(smtp?.configured || config.google.connected);
  const tlsLabel = smtp?.secure
    ? "Implicit TLS"
    : smtp?.requireTLS
      ? "STARTTLS required"
      : "STARTTLS when available";

  return (
    <section className="panel email-panel" aria-labelledby="provider-status-title">
      <div className="panel-header">
        <h2 className="panel-title" id="provider-status-title">
          Provider overview
        </h2>
        <StatusPill configured={configured} />
      </div>

      <div className="email-status-grid">
        <StatusItem label="Provider" value={config.provider} />
        <StatusItem label="Source" value={smtp?.source === "TENANT" || config.google.connected ? "Company mailbox" : "Server environment"} />
        <StatusItem label="SMTP host" value={smtp?.host ?? "Not configured"} />
        <StatusItem label="SMTP port" value={String(smtp?.port ?? 587)} />
        <StatusItem label="TLS mode" value={tlsLabel} />
        <StatusItem label="Sender" value={smtp?.fromEmail ?? "Not configured"} />
        <StatusItem
          label="Credentials"
          value={smtp?.hasPassword ? "Credentials configured" : "Credentials missing"}
        />
        <StatusItem label="Sender name" value={smtp?.fromName ?? "Not configured"} />
      </div>

      {configured ? null : (
        <div className="email-callout" role="status">
          <strong>SMTP is not configured.</strong>
          <p>
            Add SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM_EMAIL to the backend
            environment file, or save a company SMTP mailbox below.
            {smtp?.missingVariables && smtp.missingVariables.length > 0
              ? " Missing environment values: " + smtp.missingVariables.join(", ") + "."
              : ""}
          </p>
        </div>
      )}
    </section>
  );
}

export function ConnectionTest() {
  const [testedAt, setTestedAt] = useState<string | null>(null);
  const [state, formAction, pending] = useActionState(
    async (previous: EmailActionState, formData: FormData) => {
      const result = await testConnectionAction(previous, formData);
      setTestedAt(new Date().toLocaleTimeString());
      return result;
    },
    initialState,
  );

  return (
    <section className="panel email-panel" aria-labelledby="connection-test-title">
      <div className="panel-header">
        <h2 className="panel-title" id="connection-test-title">
          Connection test
        </h2>
      </div>
      <p className="muted small">
        Opens a real SMTP session and authenticates. It does not send a message.
      </p>
      <form className="form" action={formAction}>
        <Feedback state={state} />
        {testedAt ? <p className="form-hint">Last tested at {testedAt} (this session).</p> : null}
        <div className="form-actions">
          <button className="btn btn--primary" type="submit" disabled={pending}>
            {pending ? <Spinner /> : null}
            {pending ? "Testing connection..." : "Test SMTP connection"}
          </button>
        </div>
      </form>
    </section>
  );
}

export function TestEmail({ defaultEmail }: { defaultEmail: string }) {
  const [state, formAction, pending] = useActionState(sendTestEmailAction, initialState);

  return (
    <section className="panel email-panel" aria-labelledby="test-email-title">
      <div className="panel-header">
        <h2 className="panel-title" id="test-email-title">
          Test email
        </h2>
      </div>
      <p className="muted small">
        Sends a real message. SMTP acceptance does not guarantee inbox delivery.
      </p>
      <form className="form" action={formAction}>
        <div className="field">
          <label className="label" htmlFor="test-to">
            Recipient email
          </label>
          <input
            id="test-to"
            name="to"
            className="input"
            type="email"
            defaultValue={defaultEmail}
            maxLength={254}
            required
          />
        </div>
        <Feedback state={state} />
        <div className="form-actions">
          <button className="btn btn--primary" type="submit" disabled={pending}>
            {pending ? <Spinner /> : null}
            {pending ? "Sending..." : "Send test email"}
          </button>
        </div>
      </form>
    </section>
  );
}

export function NotificationPreferencesForm({ config }: { config: EmailConfigurationStatus }) {
  const [state, formAction, pending] = useActionState(saveNotificationsAction, initialState);
  const options: Array<{
    name: keyof EmailConfigurationStatus["notifications"];
    label: string;
    hint: string;
  }> = [
    {
      name: "ticketCreated",
      label: "Ticket created",
      hint: "Confirmation to the customer when a ticket is opened.",
    },
    {
      name: "ticketAssigned",
      label: "Ticket assigned",
      hint: "Notice to the agent when a ticket is assigned.",
    },
    {
      name: "publicReply",
      label: "Public reply",
      hint: "Notice to the customer when support replies publicly.",
    },
    {
      name: "statusChanged",
      label: "Ticket status changed",
      hint: "Sent when the status actually changes.",
    },
    {
      name: "priorityChanged",
      label: "Ticket priority changed",
      hint: "Sent when the priority actually changes.",
    },
  ];

  return (
    <section className="panel email-panel" aria-labelledby="notifications-title">
      <div className="panel-header">
        <h2 className="panel-title" id="notifications-title">
          Notification preferences
        </h2>
      </div>
      <p className="muted small">Saved per company. Only active users receive email.</p>
      <form className="form" action={formAction}>
        <div className="switch-stack">
          {options.map((option) => (
            <label className="switch-field" key={option.name}>
              <span>
                <span className="switch-label">{option.label}</span>
                <span className="switch-hint">{option.hint}</span>
              </span>
              <input
                type="checkbox"
                className="switch"
                name={option.name}
                defaultChecked={config.notifications[option.name]}
              />
            </label>
          ))}
        </div>
        <Feedback state={state} />
        <div className="form-actions">
          <button className="btn btn--primary" type="submit" disabled={pending}>
            {pending ? <Spinner /> : null}
            {pending ? "Saving..." : "Save preferences"}
          </button>
        </div>
      </form>
    </section>
  );
}

export function SmtpConfigurationForm({ config }: { config: EmailConfigurationStatus }) {
  const [state, formAction, pending] = useActionState(saveSmtpAction, initialState);
  const smtp = config.smtp;
  const managedByEnvironment = smtp?.source === "ENVIRONMENT" && smtp.configured;

  return (
    <section className="panel email-panel" aria-labelledby="smtp-config-title">
      <div className="panel-header">
        <h2 className="panel-title" id="smtp-config-title">
          Company SMTP mailbox
        </h2>
        <StatusPill configured={Boolean(smtp?.configured)} />
      </div>
      {managedByEnvironment ? (
        <p className="muted small">
          SMTP is managed by the server environment. Company mailbox settings are
          disabled while server SMTP is configured.
        </p>
      ) : (
        <>
          <p className="muted small">
            Save the mailbox this company sends from. The password is encrypted and is
            never shown again. For Gmail use an App Password, not your normal password.
          </p>
          <form className="form" action={formAction}>
            <div className="field">
              <label className="label" htmlFor="smtp-host">
                SMTP host
              </label>
              <input
                id="smtp-host"
                name="host"
                className="input"
                type="text"
                defaultValue={smtp?.host ?? ""}
                placeholder="smtp.gmail.com"
                maxLength={255}
                required
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="smtp-port">
                SMTP port
              </label>
              <input
                id="smtp-port"
                name="port"
                className="input"
                type="number"
                min={1}
                max={65535}
                defaultValue={smtp?.port ?? 587}
                required
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="smtp-from-email">
                Sender email
              </label>
              <input
                id="smtp-from-email"
                name="fromEmail"
                className="input"
                type="email"
                defaultValue={smtp?.fromEmail ?? ""}
                maxLength={254}
                required
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="smtp-from-name">
                Sender name
              </label>
              <input
                id="smtp-from-name"
                name="fromName"
                className="input"
                type="text"
                defaultValue={smtp?.fromName ?? ""}
                maxLength={120}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="smtp-user">
                SMTP username
              </label>
              <input
                id="smtp-user"
                name="user"
                className="input"
                type="text"
                autoComplete="username"
                maxLength={255}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="smtp-password">
                SMTP password / App Password
              </label>
              <input
                id="smtp-password"
                name="password"
                className="input"
                type="password"
                autoComplete="new-password"
                maxLength={1024}
                placeholder={smtp?.hasPassword ? "Stored password is kept when blank" : "Gmail App Password"}
              />
            </div>
            <label className="switch-field">
              <span>
                <span className="switch-label">Implicit TLS</span>
                <span className="switch-hint">
                  Use port 465. Leave off for STARTTLS on port 587.
                </span>
              </span>
              <input
                type="checkbox"
                className="switch"
                name="secure"
                defaultChecked={smtp?.secure ?? false}
              />
            </label>
            <label className="switch-field">
              <span>
                <span className="switch-label">Require STARTTLS</span>
                <span className="switch-hint">Refuse to send if TLS is unavailable.</span>
              </span>
              <input
                type="checkbox"
                className="switch"
                name="requireTLS"
                defaultChecked={smtp?.requireTLS ?? true}
              />
            </label>
            <Feedback state={state} />
            <div className="form-actions">
              <button className="btn btn--primary" type="submit" disabled={pending}>
                {pending ? <Spinner /> : null}
                {pending ? "Saving..." : "Save SMTP settings"}
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}

export function GoogleConnectionPanel({ config }: { config: EmailConfigurationStatus }) {
  const [connectState, connectAction, connectPending] = useActionState(
    connectGoogleAction,
    initialState,
  );
  const [disconnectState, disconnectAction, disconnectPending] = useActionState(
    disconnectGoogleAction,
    initialState,
  );
  const google = config.google;

  return (
    <section className="panel email-panel" aria-labelledby="google-connection-title">
      <div className="panel-header">
        <h2 className="panel-title" id="google-connection-title">
          Gmail / Google OAuth
        </h2>
        <StatusPill configured={google.connected} />
      </div>
      <div className="email-status-grid">
        <StatusItem
          label="OAuth app"
          value={google.configured ? "Configured" : "Not configured"}
        />
        <StatusItem
          label="Connected account"
          value={google.connected ? google.email ?? "Connected" : "Not connected"}
        />
        {google.connectedAt ? (
          <StatusItem
            label="Connected at"
            value={new Date(google.connectedAt).toLocaleString()}
          />
        ) : null}
      </div>

      {google.configured ? null : (
        <div className="email-callout" role="status">
          <strong>Google OAuth is not configured.</strong>
          <p>Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI on the server.</p>
        </div>
      )}

      {google.connected ? (
        <form className="form" action={disconnectAction}>
          <p className="muted small">
            Disconnecting removes the stored refresh token from this company.
          </p>
          <Feedback state={disconnectState} />
          <div className="form-actions">
            <button className="btn btn--ghost" type="submit" disabled={disconnectPending}>
              {disconnectPending ? <Spinner /> : null}
              {disconnectPending ? "Disconnecting..." : "Disconnect Google"}
            </button>
          </div>
        </form>
      ) : (
        <form className="form" action={connectAction}>
          <p className="muted small">
            Connect a Gmail account to send through the Gmail API. Google shows the
            permissions request on its own page.
          </p>
          <Feedback state={connectState} />
          <div className="form-actions">
            <button
              className="btn btn--primary"
              type="submit"
              disabled={!google.configured || connectPending}
            >
              {connectPending ? <Spinner /> : null}
              {connectPending ? "Opening Google..." : "Connect Gmail"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export function SetupInstructions() {
  return (
    <section className="panel email-panel" aria-labelledby="setup-title">
      <div className="panel-header">
        <h2 className="panel-title" id="setup-title">
          Setup
        </h2>
      </div>
      <p className="muted small">
        Server SMTP comes from backend environment variables. If the server has no
        SMTP, an admin can save a company mailbox above. Credentials are encrypted on
        the server and are never returned to the browser.
      </p>
      <p className="muted small">
        For Gmail SMTP use smtp.gmail.com, port 587, STARTTLS enabled and an App
        Password (2-Step Verification required). For Gmail API use Connect Gmail.
      </p>
      <p className="muted small">
        A connection test proves the provider accepted the session. A test email
        proves provider acceptance, not final inbox delivery.
      </p>
    </section>
  );
}

export function EmailForms({
  config,
  defaultTestEmail,
}: {
  config: EmailConfigurationStatus;
  defaultTestEmail: string;
}) {
  return (
    <div className="email-layout">
      <EmailProviderStatus config={config} />
      <div className="email-grid">
        <SmtpConfigurationForm config={config} />
        <GoogleConnectionPanel config={config} />
        <ConnectionTest />
        <TestEmail defaultEmail={defaultTestEmail} />
        <NotificationPreferencesForm config={config} />
        <SetupInstructions />
      </div>
    </div>
  );
}
