import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test, type TestContext } from "node:test";
import { ActivityModel, CommentModel, EmailConfigurationModel, TenantModel, TicketModel, UserModel, emailConfigurationSchema } from "@crm/database";
import { encryptSecret, decryptSecret } from "../src/lib/encryption.js";
import { createOAuthState, verifyOAuthState } from "../src/lib/oauth-state.js";
import { SmtpEmailProvider } from "../src/email/smtp-provider.js";
import { RelayEmailProvider } from "../src/email/relay-provider.js";
import { GoogleGmailProvider } from "../src/email/google-provider.js";
import { renderPublicReplyEmail, renderTestEmail, renderTicketCreatedEmail, renderTicketStatusChangedEmail } from "../src/email/templates.js";
import { EmailServiceUnavailableError, setEmailDeliveryHandler, type EmailDeliveryJob } from "../src/email/delivery.service.js";
import { createEmailProvider } from "../src/email/provider-factory.js";
import { withTicketMarker } from "../src/email/notification.service.js";
import { bindWorkerReadiness, createEmailDeliveryHandler, createWorkerReadinessTracker, emailJobId, emailQueueReady, pingWithTimeout, resolveDirectDeliveryMode } from "../src/email/email-queue.js";
import { testEmailSchema } from "../src/lib/email-validation.js";
import { loadEnv } from "@crm/config";
import {
  getEmailSettingsEnvironment,
  missingSmtpEnvironment,
  readSmtpEnvironment,
  readSmtpRelayEnvironment,
} from "../src/email/email-environment.js";
import {
  createGoogleAuthorizationUrl,
  getEmailConfigurationStatus,
  handleGoogleCallback,
  saveSmtpConfiguration,
  sendTestEmail,
  testEmailProvider,
} from "../src/services/email-config.service.js";
import { assignTicket, createTicket, updateTicket } from "../src/services/ticket.service.js";
import { createComment } from "../src/services/comment.service.js";
import { HttpError } from "../src/lib/http-error.js";

const tenantId = "64b7f0c2a1b3c4d5e6f78901";
const adminId = "64b7f0c2a1b3c4d5e6f78902";
const agentId = "64b7f0c2a1b3c4d5e6f78903";
const customerId = "64b7f0c2a1b3c4d5e6f78905";
const ticketId = "64b7f0c2a1b3c4d5e6f78907";

const objectId = (value: string) => ({ toString: () => value });

const userDoc = (id: string, role: "ADMIN" | "AGENT" | "CUSTOMER", extra: Record<string, unknown> = {}) => ({
  _id: objectId(id),
  name: "Test " + role,
  email: role.toLowerCase() + "@example.com",
  role,
  status: "ACTIVE",
  tenantId: objectId(tenantId),
  ...extra,
});

const ticketDoc = (overrides: Record<string, unknown> = {}) => ({
  _id: objectId(ticketId),
  tenantId: objectId(tenantId),
  subject: "Printer is broken",
  description: "It does not turn on.",
  status: "OPEN",
  priority: "NORMAL",
  channel: "WEB",
  customerId: objectId(customerId),
  createdAt: new Date("2026-12-01T10:00:00.000Z"),
  updatedAt: new Date("2026-12-01T10:00:00.000Z"),
  ...overrides,
});

const configDoc = (overrides: Record<string, unknown> = {}) => ({
  tenantId: objectId(tenantId),
  provider: "SMTP",
  smtp: {
    host: "smtp.example.com",
    port: 587,
    secure: false,
    requireTLS: true,
    user: "mailer@example.com",
    passwordEncrypted: "v1.iv.tag.data",
    fromEmail: "support@example.com",
    fromName: "Support",
  },
  notifications: {
    ticketCreated: true,
    ticketAssigned: true,
    publicReply: true,
    statusChanged: true,
    priorityChanged: true,
  },
  save: async () => undefined,
  set: () => undefined,
  ...overrides,
});

const adminActor = { userId: adminId, role: "ADMIN", tenantId } as const;
const agentActor = { userId: agentId, role: "AGENT", tenantId } as const;
const customerActor = { userId: customerId, role: "CUSTOMER", tenantId } as const;

const environment = {
  encryptionKey: "test-encryption-key",
  googleClientId: "client-id",
  googleClientSecret: "client-secret",
  googleRedirectUri: "http://localhost:4000/api/email/google/callback",
  stateSecret: "state-secret-that-is-long-enough",
  webUrl: "http://localhost:3000",
};

const selectable = (doc: unknown) => ({ select: async () => doc });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const neverCalled = (name: string) => async () => {
  throw new Error(name + " must not be called");
};

const captureJobs = (t: TestContext): EmailDeliveryJob[] => {
  const jobs: EmailDeliveryJob[] = [];
  setEmailDeliveryHandler(async (job) => {
    jobs.push(job);
  });
  t.after(() => setEmailDeliveryHandler(null));
  return jobs;
};

// --------------------------------------------------------------- Encryption

test("email credentials are encrypted and bound to the key", () => {
  const encrypted = encryptSecret("smtp-password", "first-key-first-key");
  assert.notEqual(encrypted, "smtp-password");
  assert.equal(encrypted.includes("smtp-password"), false);
  assert.equal(decryptSecret(encrypted, "first-key-first-key"), "smtp-password");
  assert.throws(() => decryptSecret(encrypted, "another-key-another"));
});

// ---------------------------------------------------------------- Providers

test("the SMTP provider sends through its transport and reports failures safely", async () => {
  const sent: Array<Record<string, unknown>> = [];
  const settings = {
    host: "smtp.example.com",
    port: 587,
    secure: false,
    requireTLS: true,
    user: "mailer@example.com",
    password: "smtp-password",
    fromEmail: "support@example.com",
    fromName: "Support",
  };
  const provider = new SmtpEmailProvider(settings, () => ({
    sendMail: async (message: Record<string, unknown>) => {
      sent.push(message);
      return {};
    },
    verify: async () => true,
  }) as never);

  const message = { to: "customer@example.com", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };
  assert.deepEqual(await provider.send(message), { ok: true, accepted: [], rejected: [] });
  assert.equal(sent[0].from, '"Support" <support@example.com>');
  // Replies go back to the mailbox, not to the no-reply sender alias.
  assert.equal(sent[0].replyTo, "support@example.com");
  assert.equal((await provider.verify()).ok, true);

  const failing = new SmtpEmailProvider(settings, () => ({
    sendMail: async () => {
      throw new Error("auth failed for smtp-password");
    },
    verify: async () => {
      throw new Error("auth failed for smtp-password");
    },
  }) as never);

  const result = await failing.send(message);
  assert.equal(result.ok, false);
  assert.equal(JSON.stringify(result).includes("smtp-password"), false);
  const status = await failing.verify();
  assert.equal(status.ok, false);
  assert.equal(status.message, "SMTP operation failed.");
});

test("the Gmail provider sends a MIME message and hides provider errors", async () => {
  const sent: string[] = [];
  const provider = new GoogleGmailProvider(
    { refreshToken: "refresh", fromEmail: "support@example.com" },
    () => ({
      getProfileEmail: async () => "support@example.com",
      sendRaw: async (raw: string) => {
        sent.push(raw);
      },
    }),
  );

  const result = await provider.send({
    to: "customer@example.com",
    subject: "Hello",
    html: "<p>Hi</p>",
    text: "Hi",
  });
  assert.deepEqual(result, { ok: true });
  const decoded = Buffer.from(sent[0], "base64url").toString("utf8");
  assert.match(decoded, /To: customer@example\.com/);
  assert.match(decoded, /Reply-To: support@example\.com/);
  assert.match(decoded, /Message-ID: </);
  assert.match(decoded, /multipart\/alternative/);

  const failing = new GoogleGmailProvider({ refreshToken: "revoked", fromEmail: "support@example.com" }, () => ({
    getProfileEmail: async () => {
      throw new Error("invalid_grant");
    },
    sendRaw: async () => {
      throw new Error("invalid_grant");
    },
  }));
  assert.equal((await failing.send({ to: "a@b.co", subject: "s", html: "h", text: "t" })).ok, false);
  assert.equal((await failing.verify()).message, "Gmail authorization expired or was revoked. Reconnect the account.");
});

// ---------------------------------------------------------------- OAuth state

test("OAuth state is signed, validated and expires", () => {
  const now = Date.now();
  const secret = "state-secret-that-is-long-enough";
  const state = createOAuthState({ tenantId, userId: adminId }, secret, now);

  const payload = verifyOAuthState(state, secret, now);
  assert.equal(payload?.tenantId, tenantId);
  assert.equal(payload?.userId, adminId);

  assert.equal(verifyOAuthState(state, "another-secret-that-is-long", now), null);
  assert.equal(verifyOAuthState(state.slice(0, -2) + "xx", secret, now), null);
  assert.equal(verifyOAuthState(state, secret, now + 11 * 60 * 1000), null);
});

test("Google authorization requires configuration and carries a signed state", async () => {
  await assert.rejects(
    () => createGoogleAuthorizationUrl(adminActor, { webUrl: "http://localhost:3000" }),
    (error: unknown) => error instanceof HttpError && error.code === "GOOGLE_NOT_CONFIGURED",
  );

  const { authorizationUrl } = await createGoogleAuthorizationUrl(adminActor, environment);
  const url = new URL(authorizationUrl);
  assert.equal(url.hostname, "accounts.google.com");
  const scopes = (url.searchParams.get("scope") ?? "").split(" ");
  assert.ok(scopes.includes("https://www.googleapis.com/auth/gmail.send"));
  assert.ok(scopes.includes("https://www.googleapis.com/auth/userinfo.email"));
  assert.equal(url.searchParams.get("access_type"), "offline");
  const state = url.searchParams.get("state") ?? "";
  assert.equal(verifyOAuthState(state, environment.stateSecret)?.tenantId, tenantId);
});

test("the Google callback rejects a missing or tampered state", async () => {
  await assert.rejects(
    () => handleGoogleCallback({ code: "code" }, environment),
    (error: unknown) => error instanceof HttpError && error.code === "INVALID_STATE",
  );
  await assert.rejects(
    () => handleGoogleCallback({ code: "code", state: "tampered.state" }, environment),
    (error: unknown) => error instanceof HttpError && error.code === "INVALID_STATE",
  );
});

// ------------------------------------------------------- Configuration status

test("email configuration status masks credentials and never returns secrets", async (t) => {
  t.mock.method(EmailConfigurationModel, "findOne", async () => null);

  const status = await getEmailConfigurationStatus(adminActor, {
    ...environment,
    smtp: {
      host: "smtp.gmail.com",
      port: 587,
      secure: false,
      requireTLS: true,
      user: "mailer@example.com",
      password: "smtp-password",
      fromEmail: "support@example.com",
      fromName: "Support",
    },
  });
  assert.equal(status.provider, "SMTP");
  assert.equal(status.smtp?.configured, true);
  assert.equal(status.smtp?.host, "smtp.gmail.com");
  assert.equal(status.smtp?.user, "ma***@example.com");
  assert.equal(status.smtp?.hasPassword, true);

  const json = JSON.stringify(status);
  assert.equal(json.includes("smtp-password"), false);
  assert.equal(json.includes("passwordEncrypted"), false);
});

test("email settings are tenant-scoped and admin-only", async (t) => {
  let filter: Record<string, unknown> | undefined;
  t.mock.method(EmailConfigurationModel, "findOne", (value: Record<string, unknown>) => {
    filter = value;
    return Promise.resolve(null);
  });

  await getEmailConfigurationStatus(adminActor, environment);
  assert.equal(filter?.tenantId, tenantId);

  await assert.rejects(
    () => getEmailConfigurationStatus(agentActor, environment),
    (error: unknown) => error instanceof HttpError && error.statusCode === 403,
  );
});

test("environment SMTP serves every tenant and tenant data is never read", async (t) => {
  t.mock.method(EmailConfigurationModel, "findOne", neverCalled("tenant configuration lookup"));

  const sent: unknown[] = [];
  const bundle = await createEmailProvider(
    {
      ...environment,
      smtp: {
        host: "smtp.gmail.com",
        port: 587,
        secure: false,
        requireTLS: true,
        user: "mailer@gmail.com",
        password: "app-password",
        fromEmail: "support@gmail.com",
      },
    },
    tenantId,
    {
      smtp: () =>
        ({
          sendMail: async (message: unknown) => {
            sent.push(message);
            return {};
          },
          verify: async () => true,
        }) as never,
    },
  );

  assert.ok(bundle);
  assert.equal(bundle.source, "ENVIRONMENT");
  assert.equal(bundle.fromEmail, "support@gmail.com");
  assert.deepEqual(
    await bundle.provider.send({ to: "a@b.co", subject: "s", html: "h", text: "t" }),
    { ok: true, accepted: [], rejected: [] },
  );
  assert.equal(sent.length, 1);
});

// ---------------------------------------------------------------- Templates

test("email templates escape user-provided HTML", () => {
  const rendered = renderTicketCreatedEmail({
    ticketId,
    subject: "<script>alert(1)</script>",
    status: "OPEN",
    priority: "NORMAL",
    recipientName: "Eve <eve@example.com>",
    actionUrl: "http://localhost:3000/tickets/" + ticketId,
  });
  assert.equal(rendered.html.includes("<script>"), false);
  assert.equal(rendered.html.includes("&lt;script&gt;"), true);
  assert.equal(rendered.text.includes("Status: OPEN"), true);
});

// ------------------------------------------------------ Notification triggers

test("creating a ticket emails the customer once", async (t) => {
  const jobs = captureJobs(t);
  t.mock.method(TicketModel, "create", async (data: Record<string, unknown>) => ticketDoc(data));
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => data);
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());
  t.mock.method(UserModel, "findOne", () => selectable(userDoc(customerId, "CUSTOMER")));

  await createTicket(customerActor, {
    subject: "Printer is broken",
    description: "It does not turn on.",
  });
  await wait(50);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].template, "ticket-created");
  assert.equal(jobs[0].message.to, "customer@example.com");
  assert.equal(jobs[0].tenantId, tenantId);
  assert.equal(JSON.stringify(jobs[0]).includes("passwordHash"), false);
});

test("assigning a ticket emails the assigned agent", async (t) => {
  const jobs = captureJobs(t);
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => data);
  t.mock.method(TicketModel, "findOneAndUpdate", async () =>
    ticketDoc({ assignedAgentId: objectId(agentId) }),
  );
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());
  t.mock.method(UserModel, "findOne", (filter: Record<string, unknown>) =>
    filter.role === undefined
      ? selectable(userDoc(agentId, "AGENT"))
      : Promise.resolve(userDoc(agentId, "AGENT")),
  );

  await assignTicket(adminActor, ticketId, { assignedAgentId: agentId });
  await wait(50);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].template, "ticket-assigned");
  assert.equal(jobs[0].message.to, "agent@example.com");
});

test("a status change emails the customer, an unchanged status sends nothing", async (t) => {
  const jobs = captureJobs(t);
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => data);
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());
  t.mock.method(UserModel, "findOne", () => selectable(userDoc(customerId, "CUSTOMER")));
  let ticketStatus = "OPEN";
  t.mock.method(TicketModel, "findOne", async () => ticketDoc({ status: ticketStatus }));
  t.mock.method(TicketModel, "findOneAndUpdate", async () =>
    ticketDoc({ status: ticketStatus }),
  );

  await updateTicket(adminActor, ticketId, { status: "IN_PROGRESS" });
  await wait(50);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].template, "ticket-status-changed");

  // Same status again: no change, no duplicate email.
  ticketStatus = "IN_PROGRESS";
  await updateTicket(adminActor, ticketId, { status: "IN_PROGRESS" });
  await wait(50);
  assert.equal(jobs.length, 1);
});

const setSmtpEnvironment = (
  t: { after: (fn: () => void) => void },
  values: { host?: string; user?: string; password?: string; from?: string },
): void => {
  const keys = ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM_EMAIL"] as const;
  const next = [values.host, values.user, values.password, values.from];
  const saved = keys.map((key) => process.env[key]);
  keys.forEach((key, index) => {
    const value = next[index];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  });
  t.after(() => {
    keys.forEach((key, index) => {
      const value = saved[index];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
  });
};

test("server SMTP without a tenant mailbox still emails the customer", async (t) => {
  const jobs = captureJobs(t);
  setSmtpEnvironment(t, {
    host: "smtp.example.com",
    user: "support@example.com",
    password: "app-password",
    from: "support@example.com",
  });
  t.mock.method(TicketModel, "create", async (data: Record<string, unknown>) => ticketDoc(data));
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => data);
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));
  t.mock.method(EmailConfigurationModel, "findOne", async () => null);
  t.mock.method(UserModel, "findOne", () => selectable(userDoc(customerId, "CUSTOMER")));

  await createTicket(customerActor, {
    subject: "Server mailbox only",
    description: "No tenant mailbox row exists.",
  });
  await wait(50);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].template, "ticket-created");
});

test("no tenant mailbox and incomplete server SMTP sends nothing", async (t) => {
  const jobs = captureJobs(t);
  setSmtpEnvironment(t, {});
  t.mock.method(TicketModel, "create", async (data: Record<string, unknown>) => ticketDoc(data));
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => data);
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));
  t.mock.method(EmailConfigurationModel, "findOne", async () => null);
  t.mock.method(UserModel, "findOne", () => selectable(userDoc(customerId, "CUSTOMER")));

  await createTicket(customerActor, {
    subject: "Nothing configured",
    description: "Neither a mailbox nor server SMTP exists.",
  });
  await wait(50);

  assert.equal(jobs.length, 0);
});
test("a disabled notification preference suppresses the email", async (t) => {
  const jobs = captureJobs(t);
  t.mock.method(TicketModel, "create", async (data: Record<string, unknown>) => ticketDoc(data));
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => data);
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));
  t.mock.method(EmailConfigurationModel, "findOne", async () =>
    configDoc({
      notifications: {
        ticketCreated: false,
        ticketAssigned: true,
        publicReply: true,
        statusChanged: true,
        priorityChanged: true,
      },
    }),
  );
  t.mock.method(UserModel, "findOne", () => selectable(userDoc(customerId, "CUSTOMER")));

  await createTicket(customerActor, { subject: "Printer", description: "Broken" });
  await wait(50);
  assert.equal(jobs.length, 0);
});

test("inactive recipients never receive email", async (t) => {
  const jobs = captureJobs(t);
  t.mock.method(TicketModel, "create", async (data: Record<string, unknown>) => ticketDoc(data));
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => data);
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());
  let recipientFilter: Record<string, unknown> | undefined;
  t.mock.method(UserModel, "findOne", (filter: Record<string, unknown>) => {
    recipientFilter = filter;
    // A suspended user cannot match the ACTIVE-scoped query.
    return selectable(null);
  });

  await createTicket(customerActor, { subject: "Printer", description: "Broken" });
  await wait(50);
  assert.equal(jobs.length, 0);
  assert.equal(recipientFilter?.status, "ACTIVE");
});

test("an internal note never generates a customer email", async (t) => {
  const jobs = captureJobs(t);
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  t.mock.method(CommentModel, "create", async (data: Record<string, unknown>) =>
    ({
      _id: objectId("64b7f0c2a1b3c4d5e6f78908"),
      ticketId: objectId(ticketId),
      authorId: objectId(adminId),
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
    }),
  );
  t.mock.method(UserModel, "findOne", () => selectable(userDoc(adminId, "ADMIN")));

  await createComment(adminActor, ticketId, { body: "Private detail", visibility: "INTERNAL" });
  await wait(50);
  assert.equal(jobs.length, 0);
});

test("a public staff reply emails the customer", async (t) => {
  const jobs = captureJobs(t);
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  t.mock.method(CommentModel, "create", async (data: Record<string, unknown>) =>
    ({
      _id: objectId("64b7f0c2a1b3c4d5e6f78908"),
      ticketId: objectId(ticketId),
      authorId: objectId(adminId),
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
    }),
  );
  // The author lookup is by actor id; the email recipient lookup is ACTIVE-scoped.
  t.mock.method(UserModel, "findOne", (filter: Record<string, unknown>) =>
    filter.status === "ACTIVE"
      ? selectable(userDoc(customerId, "CUSTOMER"))
      : selectable(userDoc(adminId, "ADMIN")),
  );
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());

  await createComment(adminActor, ticketId, { body: "Here is the fix" });
  await wait(50);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].template, "public-reply");
  assert.equal(jobs[0].message.to, "customer@example.com");
  assert.equal(jobs[0].dedupeKey, "64b7f0c2a1b3c4d5e6f78908:" + customerId);
});

test("a public agent reply names the agent and uses one dedupe key", async (t) => {
  const jobs = captureJobs(t);
  t.mock.method(TicketModel, "findOne", async () =>
    ticketDoc({ assignedAgentId: objectId(agentId) }),
  );
  t.mock.method(CommentModel, "create", async (data: Record<string, unknown>) =>
    ({
      _id: objectId("64b7f0c2a1b3c4d5e6f78908"),
      ticketId: objectId(ticketId),
      authorId: objectId(agentId),
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
    }),
  );
  t.mock.method(UserModel, "findOne", (filter: Record<string, unknown>) =>
    filter.status === "ACTIVE"
      ? selectable(userDoc(customerId, "CUSTOMER"))
      : selectable(userDoc(agentId, "AGENT")),
  );
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());

  await createComment(agentActor, ticketId, { body: "Here is the fix" });
  await wait(50);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].dedupeKey, "64b7f0c2a1b3c4d5e6f78908:" + customerId);
  assert.match(jobs[0].message.html, /Test AGENT replied to your ticket\./);
});

test("a customer chat message emails the assigned agent once", async (t) => {
  const jobs = captureJobs(t);
  t.mock.method(TicketModel, "findOne", async () =>
    ticketDoc({ assignedAgentId: objectId(agentId) }),
  );
  t.mock.method(CommentModel, "create", async (data: Record<string, unknown>) =>
    ({
      _id: objectId("64b7f0c2a1b3c4d5e6f78908"),
      ticketId: objectId(ticketId),
      authorId: objectId(customerId),
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
    }),
  );
  t.mock.method(UserModel, "findOne", () => selectable(userDoc(customerId, "CUSTOMER")));
  t.mock.method(UserModel, "find", () => ({ select: async () => [userDoc(agentId, "AGENT")] }));
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());

  await createComment(customerActor, ticketId, { body: "Any update?" });
  await wait(50);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].message.to, "agent@example.com");
  assert.equal(jobs[0].dedupeKey, "64b7f0c2a1b3c4d5e6f78908:" + agentId);
});

test("an email delivery failure never fails the saved chat message", async (t) => {
  setEmailDeliveryHandler(async () => {
    throw new Error("smtp down");
  });
  t.after(() => setEmailDeliveryHandler(null));
  t.mock.method(TicketModel, "findOne", async () =>
    ticketDoc({ assignedAgentId: objectId(agentId) }),
  );
  t.mock.method(CommentModel, "create", async (data: Record<string, unknown>) =>
    ({
      _id: objectId("64b7f0c2a1b3c4d5e6f78908"),
      ticketId: objectId(ticketId),
      authorId: objectId(customerId),
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
    }),
  );
  t.mock.method(UserModel, "findOne", () => selectable(userDoc(customerId, "CUSTOMER")));
  t.mock.method(UserModel, "find", () => ({ select: async () => [userDoc(agentId, "AGENT")] }));
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());

  const comment = await createComment(customerActor, ticketId, { body: "Any update?" });
  assert.equal(comment.body, "Any update?");
});

test("notifications do nothing when no delivery infrastructure is configured", async (t) => {
  t.mock.method(TicketModel, "create", async (data: Record<string, unknown>) => ticketDoc(data));
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => data);
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));
  t.mock.method(EmailConfigurationModel, "findOne", neverCalled("email configuration lookup"));

  // No handler is installed in unit tests, so no email work runs.
  await createTicket(customerActor, { subject: "Printer", description: "Broken" });
});
// ------------------------------------------------------ SMTP error diagnostics

test("SMTP failures are classified and never expose the password", async () => {
  const settings = {
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    requireTLS: true,
    user: "mailer@gmail.com",
    password: "smtp-password",
    fromEmail: "support@gmail.com",
  };

  const authError = Object.assign(
    new Error("Invalid login: 535-5.7.8 Username and Password not accepted"),
    { code: "EAUTH", command: "AUTH PLAIN", responseCode: 535 },
  );
  const failing = new SmtpEmailProvider(settings, () => ({
    sendMail: async () => {
      throw authError;
    },
    verify: async () => {
      throw authError;
    },
  }) as never);

  const status = await failing.verify();
  assert.equal(status.ok, false);
  assert.equal(
    status.message,
    "SMTP authentication failed. Check the username and app password.",
  );

  const sendResult = await failing.send({ to: "a@b.co", subject: "s", html: "h", text: "t" });
  assert.equal(
    sendResult.error,
    "SMTP authentication failed. Check the username and app password.",
  );
  const serialized = JSON.stringify([status, sendResult]);
  assert.equal(serialized.includes("smtp-password"), false);
  assert.equal(serialized.includes("535-5.7.8"), false);

  const certificateError = Object.assign(
    new Error("self signed certificate in certificate chain"),
    { code: "ESOCKET" },
  );
  const certificateFailure = new SmtpEmailProvider(settings, () => ({
    sendMail: async () => undefined,
    verify: async () => {
      throw certificateError;
    },
  }) as never);
  assert.equal(
    (await certificateFailure.verify()).message,
    "SMTP TLS certificate could not be verified.",
  );
});

test("SMTP diagnostic logs keep useful details but redact the password", async () => {
  const logged: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };
  try {
    const provider = new SmtpEmailProvider(
      {
        host: "smtp.gmail.com",
        port: 587,
        secure: false,
        requireTLS: true,
        user: "mailer@gmail.com",
        password: "smtp-password",
        fromEmail: "support@gmail.com",
      },
      () =>
        ({
          sendMail: async () => undefined,
          verify: async () => {
            throw Object.assign(new Error("connect failed with smtp-password"), {
              code: "ECONNECTION",
            });
          },
        }) as never,
    );
    await provider.verify();
  } finally {
    console.error = original;
  }

  const output = logged.join("\n");
  assert.equal(output.includes("smtp-password"), false);
  assert.equal(output.includes("[redacted]"), true);
  assert.equal(output.includes("ECONNECTION"), true);
});

test("the EmailConfiguration schema declares one tenantId index", () => {
  const tenantIndexes = emailConfigurationSchema
    .indexes()
    .filter(([fields]) => (fields as Record<string, unknown>).tenantId === 1);
  assert.equal(tenantIndexes.length, 1);
  assert.equal(tenantIndexes[0][1]?.unique, true);
});
// ------------------------------------------------- SMTP acceptance diagnostics

test("the SMTP provider returns message id, accepted and rejected recipients", async () => {
  const provider = new SmtpEmailProvider(
    {
      host: "smtp.gmail.com",
      port: 587,
      secure: false,
      requireTLS: true,
      user: "mailer@gmail.com",
      password: "smtp-password",
      fromEmail: "support@gmail.com",
    },
    () =>
      ({
        sendMail: async () => ({
          messageId: "<abc@example.com>",
          accepted: ["customer@example.com"],
          rejected: ["blocked@example.com"],
          response: "250 2.0.0 OK",
        }),
        verify: async () => true,
      }) as never,
  );

  const result = await provider.send({
    to: "customer@example.com",
    subject: "Hi",
    html: "<p>Hi</p>",
    text: "Hi",
  });
  assert.equal(result.ok, true);
  assert.equal(result.messageId, "<abc@example.com>");
  assert.deepEqual(result.accepted, ["customer@example.com"]);
  assert.deepEqual(result.rejected, ["blocked@example.com"]);
  assert.equal(result.responseCode, 250);
  assert.equal(result.response, "250 2.0.0 OK");
});

test("a fully rejected test email is reported as not accepted", async () => {
  const result = await sendTestEmail(
    adminActor,
    "blocked@example.com",
    {
      ...environment,
      smtp: {
        host: "smtp.gmail.com",
        port: 587,
        secure: false,
        requireTLS: true,
        user: "mailer@gmail.com",
        password: "app-password",
        fromEmail: "support@gmail.com",
      },
    },
    {
      smtp: () =>
        ({
          sendMail: async () => ({
            messageId: "<x@example.com>",
            accepted: [],
            rejected: ["blocked@example.com"],
            response: "550 5.1.1 User unknown",
          }),
          verify: async () => true,
        }) as never,
    },
  );

  assert.equal(result.ok, false);
  assert.equal(result.acceptedCount, 0);
  assert.equal(result.rejectedCount, 1);
  assert.deepEqual(result.rejectedRecipients, ["blocked@example.com"]);
  assert.equal(result.responseCode, 550);
  assert.match(result.message, /did not accept/);
});

test("an accepted test email reports SMTP acceptance, not delivery", async () => {
  const result = await sendTestEmail(
    adminActor,
    "customer@example.com",
    {
      ...environment,
      smtp: {
        host: "smtp.gmail.com",
        port: 587,
        secure: false,
        requireTLS: true,
        user: "mailer@gmail.com",
        password: "app-password",
        fromEmail: "support@gmail.com",
      },
    },
    {
      smtp: () =>
        ({
          sendMail: async () => ({
            messageId: "<ok@example.com>",
            accepted: ["customer@example.com"],
            rejected: [],
            response: "250 2.0.0 OK",
          }),
          verify: async () => true,
        }) as never,
    },
  );

  assert.equal(result.ok, true);
  assert.equal(result.messageId, "<ok@example.com>");
  assert.equal(result.acceptedCount, 1);
  assert.match(result.message, /accepted by the SMTP server/);
  assert.match(result.message, /not confirmed/);
});

test("SMTP environment configuration is parsed and validated", () => {
  const base = { JWT_SECRET: "test-secret-that-is-long-enough-for-hs256" };

  const parsed = loadEnv({
    ...base,
    SMTP_HOST: "smtp.gmail.com",
    SMTP_PORT: "587",
    SMTP_SECURE: "false",
    SMTP_REQUIRE_TLS: "true",
    SMTP_USER: "user@gmail.com",
    SMTP_PASSWORD: "app-password",
    SMTP_FROM_EMAIL: "user@gmail.com",
    SMTP_FROM_NAME: "Support",
    SMTP_CONNECTION_TIMEOUT: "15000",
  });
  assert.equal(parsed.SMTP_HOST, "smtp.gmail.com");
  assert.equal(parsed.SMTP_PORT, 587);
  assert.equal(parsed.SMTP_SECURE, false);
  assert.equal(parsed.SMTP_REQUIRE_TLS, true);
  assert.equal(parsed.SMTP_CONNECTION_TIMEOUT, 15000);
  assert.equal(parsed.EMAIL_PROVIDER, "smtp");

  // No SMTP configuration at all is valid: email stays disabled.
  assert.equal(loadEnv(base).SMTP_HOST, undefined);

  // A partial SMTP configuration is rejected.
  assert.throws(
    () => loadEnv({ ...base, SMTP_HOST: "smtp.gmail.com" }),
    (error: unknown) =>
      error instanceof Error &&
      error.message.includes("Invalid environment configuration") &&
      error.message.includes("SMTP_USER"),
  );

  // Alias names alone satisfy the same validation.
  const aliased = loadEnv({
    ...base,
    SMTP_HOST: "smtp.gmail.com",
    SMTP_USER: "user@gmail.com",
    SMTP_PASS: "app-password",
    EMAIL_FROM: "user@gmail.com",
  });
  assert.equal(aliased.SMTP_PASS, "app-password");
  assert.equal(aliased.EMAIL_FROM, "user@gmail.com");

  // Empty canonical values count as unset, so the aliases still apply.
  const withEmptyCanonical = loadEnv({
    ...base,
    SMTP_HOST: "smtp.gmail.com",
    SMTP_USER: "user@gmail.com",
    SMTP_PASSWORD: "",
    SMTP_PASS: "app-password",
    SMTP_FROM_EMAIL: "",
    EMAIL_FROM: "user@gmail.com",
  });
  assert.equal(withEmptyCanonical.SMTP_PASSWORD, undefined);
  assert.equal(withEmptyCanonical.SMTP_PASS, "app-password");
  assert.equal(withEmptyCanonical.SMTP_FROM_EMAIL, undefined);
  assert.equal(withEmptyCanonical.EMAIL_FROM, "user@gmail.com");

  // A password alias does not hide a missing sender.
  assert.throws(
    () =>
      loadEnv({
        ...base,
        SMTP_HOST: "smtp.gmail.com",
        SMTP_USER: "user@gmail.com",
        SMTP_PASS: "app-password",
      }),
    (error: unknown) =>
      error instanceof Error && error.message.includes("SMTP_FROM_EMAIL"),
  );

  // An invalid port is rejected.
  assert.throws(
    () =>
      loadEnv({
        ...base,
        SMTP_HOST: "smtp.gmail.com",
        SMTP_PORT: "not-a-port",
        SMTP_USER: "user@gmail.com",
        SMTP_PASSWORD: "app-password",
        SMTP_FROM_EMAIL: "user@gmail.com",
      }),
    (error: unknown) => error instanceof Error && error.message.includes("SMTP_PORT"),
  );
});

test("the test email recipient is validated and unknown fields are rejected", () => {
  assert.equal(testEmailSchema.safeParse({ to: "not-an-email" }).success, false);
  assert.equal(testEmailSchema.safeParse({ to: "customer@example.com" }).success, true);
  assert.equal(
    testEmailSchema.safeParse({ to: "customer@example.com", tenantId }).success,
    false,
  );
});
test("the SMTP environment reader reports missing names, never values", () => {
  const required = ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM_EMAIL"];
  const optional = ["SMTP_PORT", "SMTP_SECURE", "SMTP_REQUIRE_TLS", "SMTP_FROM_NAME"];
  const aliases = ["SMTP_PASS", "EMAIL_FROM"];
  const saved = new Map(
    [...required, ...optional, ...aliases].map((name) => [name, process.env[name]]),
  );

  try {
    for (const name of [...required, ...optional, ...aliases]) delete process.env[name];

    assert.deepEqual(missingSmtpEnvironment(), required);
    assert.equal(readSmtpEnvironment(), undefined);
    assert.equal(getEmailSettingsEnvironment().smtp, undefined);

    process.env.SMTP_HOST = "smtp.gmail.com";
    process.env.SMTP_PORT = "587";
    process.env.SMTP_SECURE = "false";
    process.env.SMTP_REQUIRE_TLS = "true";
    process.env.SMTP_USER = "user@gmail.com";
    process.env.SMTP_PASSWORD = "app-password";
    process.env.SMTP_FROM_EMAIL = "user@gmail.com";
    process.env.SMTP_FROM_NAME = "Support";

    const settings = readSmtpEnvironment();
    assert.equal(settings?.host, "smtp.gmail.com");
    assert.equal(settings?.port, 587);
    assert.equal(settings?.secure, false);
    assert.equal(settings?.requireTLS, true);
    assert.equal(settings?.fromEmail, "user@gmail.com");
    assert.deepEqual(missingSmtpEnvironment(), []);
  } finally {
    for (const [name, value] of saved.entries()) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("SMTP aliases are accepted and canonical names take priority", () => {
  const names = [
    "SMTP_HOST",
    "SMTP_USER",
    "SMTP_PASSWORD",
    "SMTP_PASS",
    "SMTP_FROM_EMAIL",
    "EMAIL_FROM",
  ];
  const saved = new Map(names.map((name) => [name, process.env[name]]));

  try {
    for (const name of names) delete process.env[name];
    process.env.SMTP_HOST = "smtp.example.com";
    process.env.SMTP_USER = "user@example.com";
    process.env.SMTP_PASS = "alias-password";
    process.env.EMAIL_FROM = "alias@example.com";

    assert.deepEqual(missingSmtpEnvironment(), []);
    const aliased = readSmtpEnvironment();
    assert.equal(aliased?.password, "alias-password");
    assert.equal(aliased?.fromEmail, "alias@example.com");

    process.env.SMTP_PASSWORD = "canonical-password";
    process.env.SMTP_FROM_EMAIL = "canonical@example.com";
    const canonical = readSmtpEnvironment();
    assert.equal(canonical?.password, "canonical-password");
    assert.equal(canonical?.fromEmail, "canonical@example.com");

    // An empty canonical value counts as unset, so the alias is used again.
    process.env.SMTP_PASSWORD = "  ";
    process.env.SMTP_FROM_EMAIL = "";
    const fallback = readSmtpEnvironment();
    assert.equal(fallback?.password, "alias-password");
    assert.equal(fallback?.fromEmail, "alias@example.com");
  } finally {
    for (const [name, value] of saved.entries()) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("the connection test uses the environment SMTP provider", async () => {
  const result = await testEmailProvider(
    adminActor,
    {
      ...environment,
      smtp: {
        host: "smtp.gmail.com",
        port: 587,
        secure: false,
        requireTLS: true,
        user: "user@gmail.com",
        password: "app-password",
        fromEmail: "user@gmail.com",
      },
    },
    {
      smtp: () =>
        ({
          sendMail: async () => ({}),
          verify: async () => true,
        }) as never,
    },
  );
  assert.deepEqual(result, { ok: true, message: "SMTP connection verified" });
});

// ------------------------------------------------- Tenant mailbox and queue ids

test("a tenant SMTP mailbox is used when the server has no SMTP", async (t) => {
  const encrypted = encryptSecret("app-password", environment.encryptionKey);
  t.mock.method(EmailConfigurationModel, "findOne", async () =>
    configDoc({
      smtp: {
        host: "smtp.gmail.com",
        port: 587,
        secure: false,
        requireTLS: true,
        user: "mailer@gmail.com",
        passwordEncrypted: encrypted,
        fromEmail: "support@gmail.com",
        fromName: "Support",
      },
    }),
  );

  let options: Record<string, unknown> | undefined;
  const bundle = await createEmailProvider(environment, tenantId, {
    smtp: (value) => {
      options = value as Record<string, unknown>;
      return {
        sendMail: async () => ({ accepted: ["customer@example.com"] }),
        verify: async () => true,
      } as never;
    },
  });

  assert.ok(bundle);
  assert.equal(bundle.source, "TENANT");
  assert.equal(bundle.fromEmail, "support@gmail.com");
  assert.equal(options?.host, "smtp.gmail.com");
  assert.equal((options?.auth as { user?: string; pass?: string }).user, "mailer@gmail.com");
  assert.equal((options?.auth as { user?: string; pass?: string }).pass, "app-password");
});

test("saving a tenant SMTP mailbox encrypts the password and never returns it", async (t) => {
  let current: Record<string, unknown> | undefined = configDoc({
    _id: objectId("64b7f0c2a1b3c4d5e6f78920"),
    smtp: undefined,
    set: (key: string, value: unknown) => {
      if (key === "smtp") current = { ...current, smtp: value };
    },
  });
  t.mock.method(EmailConfigurationModel, "findOne", async () => current);
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => data);

  const status = await saveSmtpConfiguration(
    adminActor,
    {
      host: "smtp.gmail.com",
      port: 587,
      secure: false,
      requireTLS: true,
      user: "mailer@gmail.com",
      password: "app-password",
      fromEmail: "mailer@gmail.com",
    },
    environment,
  );

  assert.equal(status.smtp?.source, "TENANT");
  assert.equal(status.smtp?.hasPassword, true);
  assert.equal(JSON.stringify(status).includes("app-password"), false);
  const stored = current?.smtp as Record<string, unknown>;
  assert.equal(
    decryptSecret(String(stored.passwordEncrypted), environment.encryptionKey),
    "app-password",
  );
});

test("email job ids are stable, distinct and BullMQ-safe", () => {
  const first = emailJobId("comment:1:user:2");
  assert.equal(first, emailJobId("comment:1:user:2"));
  assert.notEqual(first, emailJobId("comment:1:user:3"));
  assert.equal(first?.includes(":"), false);
  assert.equal(emailJobId(undefined), undefined);
});

test("the delivery handler never falls back to direct SMTP when the queue is unavailable", async () => {
  const handler = createEmailDeliveryHandler(null);
  await assert.rejects(
    () =>
      handler({
        tenantId,
        template: "ticket-created",
        message: { to: "customer@example.com", subject: "s", html: "<p>x</p>", text: "x" },
        requestedAt: new Date().toISOString(),
      }),
    (error: unknown) =>
      error instanceof EmailServiceUnavailableError &&
      error.code === "EMAIL_SERVICE_UNAVAILABLE",
  );
});

test("the delivery handler enqueues into the BullMQ queue when it is available", async () => {
  const jobs: EmailDeliveryJob[] = [];
  const handler = createEmailDeliveryHandler({
    enqueue: async (job) => {
      jobs.push(job);
    },
    close: async () => undefined,
  });
  const job: EmailDeliveryJob = {
    tenantId,
    template: "ticket-created",
    message: { to: "customer@example.com", subject: "s", html: "<p>x</p>", text: "x" },
    requestedAt: new Date().toISOString(),
    dedupeKey: "ticket-created:1:customer",
  };

  await handler(job);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0], job);
});

test("ticket subjects carry a stable threading marker exactly once", () => {
  const marker = "[#" + ticketId + "]";
  assert.equal(withTicketMarker("Ticket created: Printer", ticketId), "Ticket created: Printer " + marker);
  assert.equal(withTicketMarker("Re: " + marker, ticketId), "Re: " + marker);
});

test("the test email uses the configured web URL and does not claim delivery", () => {
  const email = renderTestEmail("there", "SMTP", "https://crm.example.com/settings/email");
  assert.equal(email.html.includes("https://crm.example.com/settings/email"), true);
  assert.equal(email.text.includes("https://crm.example.com/settings/email"), true);
  assert.equal(/delivered|delivery works/i.test(email.html), false);
});

const deliveryJob = (dedupeKey?: string): EmailDeliveryJob => ({
  tenantId: "64b7f0c2a1b3c4d5e6f78901",
  template: "ticket-created",
  message: {
    to: "customer@example.com",
    subject: "Ticket created",
    text: "text",
    html: "<p>text</p>",
  },
  requestedAt: new Date().toISOString(),
  ...(dedupeKey === undefined ? {} : { dedupeKey }),
});

test("development direct delivery is explicit and sends once per dedupe key", async () => {
  const sent: string[] = [];
  const handler = createEmailDeliveryHandler(null, {
    deliver: async (job) => {
      sent.push(job.dedupeKey ?? "no-key");
    },
  });

  await handler(deliveryJob("ticket-created:1:2"));
  await handler(deliveryJob("ticket-created:1:2"));

  assert.deepEqual(sent, ["ticket-created:1:2"]);
});

test("direct delivery errors are not swallowed", async () => {
  const handler = createEmailDeliveryHandler(null, {
    deliver: async () => {
      throw new Error("SMTP connection failed");
    },
  });

  await assert.rejects(handler(deliveryJob("retry-me")), /SMTP connection failed/);
});

test("direct delivery mode is refused in production", () => {
  assert.equal(resolveDirectDeliveryMode({ nodeEnv: "production", directDelivery: true }), false);
  assert.equal(resolveDirectDeliveryMode({ nodeEnv: "development", directDelivery: true }), true);
  assert.equal(resolveDirectDeliveryMode({ nodeEnv: "development", directDelivery: false }), false);
  assert.equal(resolveDirectDeliveryMode({ nodeEnv: undefined, directDelivery: true }), true);
});

test("ticket emails include the id, description, transition and actual reply text", () => {
  const base = {
    ticketId,
    subject: "Printer is broken",
    status: "OPEN",
    priority: "NORMAL",
    recipientName: "Test CUSTOMER",
    actionUrl: "http://localhost:3000/tickets/" + ticketId,
  };

  const created = renderTicketCreatedEmail({ ...base, description: "It does not turn on." });
  assert.match(created.html, /It does not turn on\./);
  assert.match(created.html, new RegExp(ticketId));

  const status = renderTicketStatusChangedEmail({
    ...base,
    status: "IN_PROGRESS",
    previousStatus: "OPEN",
  });
  assert.match(status.html, /from OPEN to IN_PROGRESS/);

  const reply = renderPublicReplyEmail({
    ...base,
    replyPreview: "Here is the fix",
    messageTimestamp: "2026-12-13T10:00:00.000Z",
  });
  assert.match(reply.html, /Here is the fix/);
  assert.match(reply.subject, /\[Ticket #/);
  assert.match(reply.html, /2026-12-13T10:00:00\.000Z/);
});
test("the SMTP sender address is never used as a notification recipient", async (t) => {
  const sender = "smtp-sender@example.com";
  const previousFrom = process.env.SMTP_FROM_EMAIL;
  const previousUser = process.env.SMTP_USER;
  process.env.SMTP_FROM_EMAIL = sender;
  process.env.SMTP_USER = sender;
  t.after(() => {
    if (previousFrom === undefined) delete process.env.SMTP_FROM_EMAIL;
    else process.env.SMTP_FROM_EMAIL = previousFrom;
    if (previousUser === undefined) delete process.env.SMTP_USER;
    else process.env.SMTP_USER = previousUser;
  });

  const jobs = captureJobs(t);
  t.mock.method(TicketModel, "create", async (data: Record<string, unknown>) => ticketDoc(data));
  t.mock.method(ActivityModel, "create", async (data: unknown) => data);
  t.mock.method(UserModel, "find", () => ({ select: () => [] }));
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());
  t.mock.method(UserModel, "findOne", () => selectable(userDoc(customerId, "CUSTOMER")));

  await createTicket(customerActor, { subject: "Printer is broken", description: "It does not turn on." });
  await wait(50);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.message.to, "customer@example.com");
  assert.notEqual(jobs[0]?.message.to, sender);
});

test("an invalid recipient email is skipped", async (t) => {
  const jobs = captureJobs(t);
  t.mock.method(TicketModel, "create", async (data: Record<string, unknown>) => ticketDoc(data));
  t.mock.method(ActivityModel, "create", async (data: unknown) => data);
  t.mock.method(UserModel, "find", () => ({ select: () => [] }));
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());
  t.mock.method(UserModel, "findOne", () =>
    selectable({ ...userDoc(customerId, "CUSTOMER"), email: "not-an-email" }),
  );

  await createTicket(customerActor, { subject: "Printer is broken", description: "It does not turn on." });
  await wait(50);

  assert.equal(jobs.length, 0);
});

test("a reassigned ticket notifies only the newly assigned agent", async (t) => {
  const previousAgentEmail = "previous-agent@example.com";
  const jobs = captureJobs(t);
  t.mock.method(TicketModel, "findOneAndUpdate", async () =>
    ticketDoc({ assignedAgentId: objectId(agentId) }),
  );
  t.mock.method(ActivityModel, "create", async (data: unknown) => data);
  t.mock.method(UserModel, "find", () => ({ select: () => [] }));
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());
  t.mock.method(UserModel, "findOne", (filter: Record<string, any>) => filter.role === "AGENT" ? userDoc(agentId, "AGENT") : selectable(userDoc(agentId, "AGENT")));

  await assignTicket(adminActor, ticketId, { assignedAgentId: agentId });
  await wait(50);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.template, "ticket-assigned");
  assert.equal(jobs[0]?.message.to, "agent@example.com");
  assert.equal(jobs.some((job) => job.message.to === previousAgentEmail), false);
});

test("tenant staff notifications never include Super Admin", async (t) => {
  const jobs = captureJobs(t);
  const staffFilter: Record<string, any>[] = [];
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  t.mock.method(CommentModel, "create", async (data: Record<string, unknown>) => ({
    ...data,
    _id: objectId("64b7f0c2a1b3c4d5e6f78908"),
    authorId: objectId(customerId),
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());
  t.mock.method(UserModel, "findOne", (filter: Record<string, any>) =>
    filter.status === "ACTIVE"
      ? selectable(userDoc(customerId, "CUSTOMER"))
      : selectable(userDoc(adminId, "ADMIN")),
  );
  t.mock.method(UserModel, "find", (filter: Record<string, any>) => {
    staffFilter.push(filter);
    return { select: async () => [userDoc(adminId, "ADMIN"), userDoc(agentId, "AGENT")] };
  });

  await createComment(customerActor, ticketId, { body: "Any update?" });
  await wait(50);

  assert.equal(staffFilter.length, 1);
  assert.deepEqual(staffFilter[0]?.role, { $in: ["ADMIN", "AGENT"] });
  assert.equal(JSON.stringify(staffFilter[0]).includes("SUPER_ADMIN"), false);
  assert.equal(jobs.length, 2);
});

// ------------------------------------------------------ SMTP relay provider

test("the SMTP relay environment requires a URL and secret and reads sender aliases", () => {
  const names = [
    "SMTP_RELAY_URL",
    "SMTP_RELAY_SECRET",
    "SMTP_RELAY_TIMEOUT_MS",
    "SMTP_FROM_EMAIL",
    "EMAIL_FROM",
    "SMTP_FROM_NAME",
    "SMTP_USER",
  ];
  const saved = new Map(names.map((name) => [name, process.env[name]]));

  try {
    for (const name of names) delete process.env[name];
    assert.equal(readSmtpRelayEnvironment(), undefined);

    process.env.SMTP_RELAY_URL = "https://crm.example.com/api/email/relay/";
    assert.equal(readSmtpRelayEnvironment(), undefined);

    process.env.SMTP_RELAY_SECRET = "relay-secret-that-is-long-enough-123456";
    process.env.EMAIL_FROM = "alias@example.com";
    process.env.SMTP_FROM_NAME = "Support";
    process.env.SMTP_RELAY_TIMEOUT_MS = "5000";

    const relay = readSmtpRelayEnvironment();
    assert.equal(relay?.url, "https://crm.example.com/api/email/relay");
    assert.equal(relay?.secret, "relay-secret-that-is-long-enough-123456");
    assert.equal(relay?.fromEmail, "alias@example.com");
    assert.equal(relay?.fromName, "Support");
    assert.equal(relay?.timeoutMs, 5000);

    // Canonical sender still wins over the alias.
    process.env.SMTP_FROM_EMAIL = "canonical@example.com";
    assert.equal(readSmtpRelayEnvironment()?.fromEmail, "canonical@example.com");
  } finally {
    for (const [name, value] of saved.entries()) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("the SMTP relay is selected over direct SMTP only when configured", async () => {
  let smtpCreated = 0;
  const smtpFactory = () => {
    smtpCreated += 1;
    return {} as never;
  };
  const smtpSettings = {
    host: "smtp.example.com",
    port: 465,
    secure: true,
    requireTLS: false,
    user: "user@example.com",
    password: "password",
    fromEmail: "from@example.com",
  };

  const direct = await createEmailProvider({ smtp: smtpSettings }, undefined, {
    smtp: smtpFactory,
  });
  assert.ok(direct?.provider instanceof SmtpEmailProvider);
  assert.equal(smtpCreated, 1);

  const relayBodies: Array<Record<string, unknown>> = [];
  const relayFetch = async (url: string, init: RequestInit) => {
    assert.equal(url, "https://relay.example.com/api/email/relay");
    relayBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return new Response(JSON.stringify({ ok: true, messageId: "relay-1" }), { status: 200 });
  };

  const relayed = await createEmailProvider(
    {
      smtp: smtpSettings,
      smtpRelay: { url: "https://relay.example.com/api/email/relay", secret: "relay-secret" },
    },
    undefined,
    { smtp: smtpFactory, relay: relayFetch },
  );
  assert.ok(relayed?.provider instanceof RelayEmailProvider);
  // The relay path never builds the direct SMTP transporter.
  assert.equal(smtpCreated, 1);

  const result = await relayed!.provider.send({
    to: "customer@example.com",
    subject: "Subject",
    text: "Body",
  });
  assert.equal(result.ok, true);
  assert.equal(relayBodies[0]?.operation, "send");
});

test("the relay provider sends and verifies with the Bearer secret", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const fetchImpl = async (_url: string, init: RequestInit) => {
    assert.equal(
      (init.headers as Record<string, string>).authorization,
      "Bearer relay-secret",
    );
    bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return new Response(
      JSON.stringify({ ok: true, messageId: "m1", accepted: ["customer@example.com"] }),
      { status: 200 },
    );
  };

  const provider = new RelayEmailProvider(
    { url: "https://relay.example.com", secret: "relay-secret", timeoutMs: 1000 },
    fetchImpl,
  );

  assert.equal((await provider.verify()).ok, true);
  const sent = await provider.send({
    to: "customer@example.com",
    subject: "Subject",
    text: "Body",
    cc: ["cc@example.com"],
    replyTo: "reply@example.com",
  });
  assert.equal(sent.ok, true);
  assert.equal(bodies[0]?.operation, "verify");
  assert.equal(bodies[1]?.operation, "send");
});

test("the relay provider fails safely on rejection, network errors and timeouts", async () => {
  const rejected = new RelayEmailProvider(
    { url: "https://relay.example.com", secret: "secret" },
    async () => new Response(JSON.stringify({ ok: false }), { status: 502 }),
  );
  assert.equal(
    (await rejected.send({ to: "customer@example.com", subject: "S", text: "T" })).ok,
    false,
  );

  const unreachable = new RelayEmailProvider(
    { url: "https://relay.example.com", secret: "secret" },
    async () => {
      throw new Error("connect ECONNREFUSED relay.example.com:443");
    },
  );
  const networkResult = await unreachable.send({
    to: "customer@example.com",
    subject: "S",
    text: "T",
  });
  assert.equal(networkResult.ok, false);
  assert.doesNotMatch(networkResult.error ?? "", /relay\.example\.com|ECONNREFUSED/);

  const slow = new RelayEmailProvider(
    { url: "https://relay.example.com", secret: "secret", timeoutMs: 10 },
    (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () =>
          reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
        );
      }),
  );
  assert.equal(
    (await slow.send({ to: "customer@example.com", subject: "S", text: "T" })).ok,
    false,
  );
});

test("worker readiness tracks ready, paused, stopped and reconnected states", () => {
  const worker = {
    running: true,
    paused: false,
    isRunning() {
      return this.running;
    },
    isPaused() {
      return this.paused;
    },
  };
  const tracker = createWorkerReadinessTracker(worker);

  // Not ready until the worker's own ready event.
  assert.equal(tracker.isReady(), false);

  tracker.markReady();
  assert.equal(tracker.isReady(), true);

  worker.paused = true;
  assert.equal(tracker.isReady(), false);
  worker.paused = false;

  worker.running = false;
  assert.equal(tracker.isReady(), false);
  worker.running = true;

  // A connection/worker error revokes readiness until the next ready event.
  tracker.markUnavailable();
  assert.equal(tracker.isReady(), false);
  tracker.markReady();
  assert.equal(tracker.isReady(), true);

  // Shutdown is terminal: a late ready event cannot restore readiness.
  tracker.markStopped();
  assert.equal(tracker.isReady(), false);
  tracker.markReady();
  assert.equal(tracker.isReady(), false);
});

test("worker readiness recovers after reconnect but not after shutdown", () => {
  const worker = { isRunning: () => true, isPaused: () => false };
  const tracker = createWorkerReadinessTracker(worker);
  const workerEvents = new EventEmitter();
  const connectionEvents = new EventEmitter();
  bindWorkerReadiness(tracker, workerEvents, connectionEvents);

  assert.equal(tracker.isReady(), false);

  workerEvents.emit("ready");
  assert.equal(tracker.isReady(), true);

  workerEvents.emit("error", new Error("redis down"));
  assert.equal(tracker.isReady(), false);

  // ioredis emits ready again after reconnecting.
  connectionEvents.emit("ready");
  assert.equal(tracker.isReady(), true);

  workerEvents.emit("closed");
  assert.equal(tracker.isReady(), false);

  // A late reconnect must not resurrect a closed worker.
  connectionEvents.emit("ready");
  assert.equal(tracker.isReady(), false);
});

test("worker readiness follows the blocking connection, not the main connection", () => {
  const worker = { isRunning: () => true, isPaused: () => false };
  const tracker = createWorkerReadinessTracker(worker);
  const workerEvents = new EventEmitter();
  const workerConnection = new EventEmitter();
  const mainConnection = new EventEmitter();

  bindWorkerReadiness(tracker, workerEvents, workerConnection);
  // The main Queue connection is deliberately not bound.
  assert.equal(mainConnection.listenerCount("ready"), 0);

  workerEvents.emit("ready");
  assert.equal(tracker.isReady(), true);

  workerEvents.emit("error", new Error("blocking connection lost"));
  assert.equal(tracker.isReady(), false);

  // The main connection recovers while the Worker blocking connection is down.
  mainConnection.emit("ready");
  assert.equal(tracker.isReady(), false);

  // Only the Worker's blocking connection restores readiness.
  workerConnection.emit("ready");
  assert.equal(tracker.isReady(), true);

  // Shutdown stays terminal.
  workerEvents.emit("closed");
  assert.equal(tracker.isReady(), false);
  workerConnection.emit("ready");
  assert.equal(tracker.isReady(), false);
});

test("pingWithTimeout never hangs on a dead connection", async () => {
  assert.equal(await pingWithTimeout({ ping: async () => "PONG" }), true);
  assert.equal(await pingWithTimeout({ ping: async () => "NO" }), false);
  assert.equal(
    await pingWithTimeout({ ping: () => Promise.reject(new Error("down")) }),
    false,
  );
  assert.equal(
    await pingWithTimeout({ ping: () => new Promise<string>(() => {}) }, 10),
    false,
  );
});

test("emailQueueReady requires Redis ping and worker readiness", async () => {
  const base = {
    enqueue: async () => undefined,
    close: async () => undefined,
  };

  assert.equal(await emailQueueReady(null), false);
  assert.equal(
    await emailQueueReady({ ...base, ping: async () => false, isWorkerReady: () => true }),
    false,
  );
  assert.equal(
    await emailQueueReady({ ...base, ping: async () => true, isWorkerReady: () => false }),
    false,
  );
  assert.equal(
    await emailQueueReady({ ...base, ping: async () => true, isWorkerReady: () => true }),
    true,
  );
});