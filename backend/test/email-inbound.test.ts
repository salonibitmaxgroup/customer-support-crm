import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CommentModel,
  EmailConfigurationModel,
  InboundEmailModel,
  TicketModel,
  UserModel,
} from "@crm/database";
import { setEmailDeliveryHandler } from "../src/email/delivery.service.js";
import { notifyTicketCreated } from "../src/email/notification.service.js";
import { processInboundEmail } from "../src/services/inbound-email.service.js";

const tenantId = "64b7f0c2a1b3c4d5e6f78901";
const otherTenantId = "64b7f0c2a1b3c4d5e6f7890a";
const customerId = "64b7f0c2a1b3c4d5e6f78905";
const ticketId = "64b7f0c2a1b3c4d5e6f78907";
const recordId = "64b7f0c2a1b3c4d5e6f7890b";
const commentId = "64b7f0c2a1b3c4d5e6f7890c";

const objectId = (value: string) => ({ toString: () => value });

const configDoc = (overrides: Record<string, unknown> = {}) => ({
  tenantId: objectId(tenantId),
  provider: "SMTP",
  smtp: { fromEmail: "support@example.com" },
  notifications: {
    ticketCreated: true,
    ticketAssigned: true,
    publicReply: true,
    statusChanged: true,
    priorityChanged: true,
  },
  enabled: true,
  ...overrides,
});

const customerDoc = () => ({
  _id: objectId(customerId),
  name: "Test Customer",
  email: "customer@example.com",
  role: "CUSTOMER",
  status: "ACTIVE",
  tenantId: objectId(tenantId),
});

const ticketDoc = (overrides: Record<string, unknown> = {}) => ({
  _id: objectId(ticketId),
  tenantId: objectId(tenantId),
  subject: "Printer is broken",
  description: "It does not turn on.",
  status: "OPEN",
  priority: "NORMAL",
  channel: "EMAIL",
  customerId: objectId(customerId),
  createdAt: new Date("2026-12-01T10:00:00.000Z"),
  updatedAt: new Date("2026-12-01T10:00:00.000Z"),
  ...overrides,
});

const message = (overrides: Record<string, unknown> = {}) => ({
  messageId: "<incoming-1@example.com>",
  from: "customer@example.com",
  to: ["support@example.com"],
  subject: "Printer is broken",
  text: "It does not turn on.",
  ...overrides,
});

test("inbound email creates a ticket for a customer of the resolved tenant", async (t) => {
  let configFilter: Record<string, unknown> | undefined;
  let createdTicket: Record<string, unknown> | undefined;
  t.mock.method(EmailConfigurationModel, "findOne", async (filter: Record<string, unknown>) => {
    configFilter = filter;
    return configDoc();
  });
  t.mock.method(InboundEmailModel, "create", async () => ({ _id: objectId(recordId) }));
  t.mock.method(InboundEmailModel, "updateOne", async () => ({}));
  t.mock.method(UserModel, "findOne", async () => customerDoc());
  t.mock.method(TicketModel, "create", async (data: Record<string, unknown>) => {
    createdTicket = data;
    return ticketDoc(data);
  });

  const result = await processInboundEmail(message());

  assert.equal(result.outcome, "ticket_created");
  assert.equal(result.ticketId, ticketId);
  assert.equal(createdTicket?.channel, "EMAIL");
  assert.equal(String(createdTicket?.tenantId), tenantId);
  assert.equal(String(createdTicket?.customerId), customerId);
  const mailboxFilter = JSON.stringify(configFilter);
  assert.equal(mailboxFilter.includes("support@example.com"), true);
  assert.equal(mailboxFilter.includes("smtp.fromEmail"), true);
});

test("inbound email is idempotent by Message-ID", async (t) => {
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());
  t.mock.method(InboundEmailModel, "create", async () => {
    throw Object.assign(new Error("duplicate key"), { code: 11000 });
  });
  t.mock.method(InboundEmailModel, "findOne", async () => ({
    ticketId: objectId(ticketId),
  }));

  const result = await processInboundEmail(message());

  assert.equal(result.outcome, "duplicate");
  assert.equal(result.ticketId, ticketId);
});

test("inbound reply threads to an existing ticket in the same tenant", async (t) => {
  let ticketFilter: Record<string, unknown> | undefined;
  let createdComment: Record<string, unknown> | undefined;
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());
  t.mock.method(InboundEmailModel, "create", async () => ({ _id: objectId(recordId) }));
  t.mock.method(InboundEmailModel, "updateOne", async () => ({}));
  t.mock.method(UserModel, "findOne", async () => customerDoc());
  t.mock.method(TicketModel, "findOne", async (filter: Record<string, unknown>) => {
    ticketFilter = filter;
    return ticketDoc();
  });
  t.mock.method(TicketModel, "updateOne", async () => ({}));
  t.mock.method(CommentModel, "create", async (data: Record<string, unknown>) => {
    createdComment = data;
    return { _id: objectId(commentId) };
  });

  const result = await processInboundEmail(
    message({ references: ["<ticket-" + ticketId + "@crm.local>"] }),
  );

  assert.equal(result.outcome, "reply_added");
  assert.equal(result.commentId, commentId);
  assert.equal(String(ticketFilter?.tenantId), tenantId);
  assert.equal(String(ticketFilter?._id), ticketId);
  assert.equal(createdComment?.visibility, "PUBLIC");
});

test("a thread for a ticket outside the tenant is ignored", async (t) => {
  const updates: Record<string, unknown>[] = [];
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());
  t.mock.method(InboundEmailModel, "create", async () => ({ _id: objectId(recordId) }));
  t.mock.method(InboundEmailModel, "updateOne", async (_filter: unknown, update: Record<string, unknown>) => {
    updates.push(update);
    return {};
  });
  t.mock.method(UserModel, "findOne", async () => customerDoc());
  // The tenant-scoped lookup cannot find a ticket from another tenant.
  t.mock.method(TicketModel, "findOne", async () => null);

  const result = await processInboundEmail(
    message({ references: ["<ticket-" + ticketId + "@crm.local>"] }),
  );

  assert.equal(result.outcome, "ignored");
  assert.equal(result.reason, "ticket not found in tenant");
  assert.equal(JSON.stringify(updates).includes("IGNORED"), true);
});

test("an unknown sender is ignored and recorded", async (t) => {
  const updates: Record<string, unknown>[] = [];
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());
  t.mock.method(InboundEmailModel, "create", async () => ({ _id: objectId(recordId) }));
  t.mock.method(InboundEmailModel, "updateOne", async (_filter: unknown, update: Record<string, unknown>) => {
    updates.push(update);
    return {};
  });
  t.mock.method(UserModel, "findOne", async () => null);

  const result = await processInboundEmail(message());

  assert.equal(result.outcome, "ignored");
  assert.equal(result.reason, "unknown sender");
  assert.equal(JSON.stringify(updates).includes("IGNORED"), true);
});

test("an unknown mailbox is ignored without persisting metadata", async (t) => {
  t.mock.method(EmailConfigurationModel, "findOne", async () => null);
  t.mock.method(InboundEmailModel, "create", async () => {
    throw new Error("must not persist an unknown mailbox message");
  });

  const result = await processInboundEmail(message({ to: ["unknown@example.com"] }));

  assert.equal(result.outcome, "ignored");
  assert.equal(result.reason, "unknown mailbox");
});

test("attachment metadata is recorded but content is not accepted", async (t) => {
  let createdTicket: Record<string, unknown> | undefined;
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());
  t.mock.method(InboundEmailModel, "create", async () => ({ _id: objectId(recordId) }));
  t.mock.method(InboundEmailModel, "updateOne", async () => ({}));
  t.mock.method(UserModel, "findOne", async () => customerDoc());
  t.mock.method(TicketModel, "create", async (data: Record<string, unknown>) => {
    createdTicket = data;
    return ticketDoc(data);
  });

  const result = await processInboundEmail(
    message({
      attachments: [{ filename: "error.log", contentType: "text/plain", size: 2048 }],
    }),
  );

  assert.equal(result.outcome, "ticket_created");
  assert.equal(String(createdTicket?.description).includes("error.log"), true);
});

test("a staff sender cannot open a new ticket by email", async (t) => {
  t.mock.method(EmailConfigurationModel, "findOne", async () => configDoc());
  t.mock.method(InboundEmailModel, "create", async () => ({ _id: objectId(recordId) }));
  t.mock.method(InboundEmailModel, "updateOne", async () => ({}));
  t.mock.method(UserModel, "findOne", async () => ({
    ...customerDoc(),
    role: "AGENT",
  }));

  const result = await processInboundEmail(message());

  assert.equal(result.outcome, "ignored");
  assert.equal(result.reason, "only a customer can open a ticket by email");
});

test("a paused mailbox sends no notification email", async (t) => {
  const jobs: unknown[] = [];
  setEmailDeliveryHandler(async (job) => {
    jobs.push(job);
  });
  t.after(() => setEmailDeliveryHandler(null));
  t.mock.method(EmailConfigurationModel, "findOne", async () =>
    configDoc({ enabled: false }),
  );
  t.mock.method(UserModel, "findOne", async () => ({
    ...customerDoc(),
    name: "Test Customer",
    email: "customer@example.com",
  }));

  notifyTicketCreated(ticketDoc() as Parameters<typeof notifyTicketCreated>[0]);
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.equal(jobs.length, 0);
});

test("the mailbox lookup is scoped by recipient and never by a payload tenant", async (t) => {
  let configFilter: Record<string, unknown> | undefined;
  t.mock.method(EmailConfigurationModel, "findOne", async (filter: Record<string, unknown>) => {
    configFilter = filter;
    return configDoc({ tenantId: objectId(otherTenantId) });
  });
  t.mock.method(InboundEmailModel, "create", async () => ({ _id: objectId(recordId) }));
  t.mock.method(InboundEmailModel, "updateOne", async () => ({}));
  t.mock.method(UserModel, "findOne", async () => customerDoc());
  t.mock.method(TicketModel, "create", async () => ticketDoc());

  await processInboundEmail(message());

  const serialized = JSON.stringify(configFilter);
  assert.equal(serialized.includes("support@example.com"), true);
  assert.equal(serialized.includes("tenantId"), false);
});
