/**
 * Real-MongoDB integration tests for Live Customer Chat.
 *
 * Safety:
 * - Reads MONGODB_URI from the process environment only. It is never logged.
 * - Refuses to connect unless the URI targets `crm_livechat_test`.
 * - Re-checks the connected database name after connecting.
 * - Verifies the active-conversation unique index, read-only.
 * - Never runs a migration and never creates, drops or modifies indexes.
 * - Cleans up only the tenant, user and conversation ids created by this run.
 *
 * Run with: pnpm --filter @crm/api test:integration
 * Without MONGODB_URI every test skips and the process exits successfully.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { TenantUserContext } from "@crm/auth";
import {
  CommentModel,
  LiveChatConversationModel,
  LiveChatMessageModel,
  TenantModel,
  TicketModel,
  UserModel,
  connectDatabase,
  disconnectDatabase,
  isDatabaseConnected,
  verifyActiveIndex,
} from "@crm/database";
import {
  acceptLiveChat,
  endLiveChat,
  openLiveChat,
  postLiveChatMessage,
  requestLiveChat,
  syncAgentLiveChats,
} from "../src/services/livechat.service.js";

const EXPECTED_DATABASE = "crm_livechat_test";

const rawUri = process.env.MONGODB_URI?.trim();
const isConfigured = rawUri !== undefined && rawUri.length > 0;

/** Parse only the database segment. The full URI is never printed. */
function databaseNameFromUri(uri: string): string | null {
  try {
    const url = new URL(uri);
    const name = decodeURIComponent(url.pathname.replace(/^\//, ""));
    if (name.length === 0) return null;
    return name.split("/")[0] ?? null;
  } catch {
    return null;
  }
}

const uriDatabase = isConfigured ? databaseNameFromUri(rawUri) : null;
const canRun = isConfigured && uriDatabase === EXPECTED_DATABASE;
const skipReason = !isConfigured
  ? "MONGODB_URI is not set; skipping real-MongoDB live-chat integration tests"
  : `Refusing to run: MONGODB_URI targets "${uriDatabase ?? "unknown"}", expected "${EXPECTED_DATABASE}"`;
const integrationSkip: false | string = canRun ? false : skipReason;

const runId = randomUUID().slice(0, 8);
const createdTenantIds = new Set<string>();
const createdUserIds = new Set<string>();
const createdConversationIds = new Set<string>();

const actor = (
  tenantId: string,
  userId: string,
  role: "CUSTOMER" | "AGENT",
): TenantUserContext => ({ tenantId, userId, role }) as TenantUserContext;

const trackConversation = (id: string | undefined): string => {
  assert.ok(id, "expected a conversation id");
  createdConversationIds.add(id);
  return id;
};

const makeTenant = async (suffix: string) => {
  const tenant = await TenantModel.create({
    name: `Live chat integration ${runId} ${suffix}`,
    slug: `lc-it-${runId}-${suffix}`,
    status: "ACTIVE",
  });
  createdTenantIds.add(tenant._id.toString());
  return tenant;
};

const makeUser = async (
  tenantId: string,
  role: "CUSTOMER" | "AGENT",
  suffix: string,
) => {
  const user = await UserModel.create({
    name: `Integration ${role} ${suffix}`,
    email: `lc-it-${runId}-${suffix}@example.test`,
    // A dummy value, not a credential. The field is required by the schema.
    passwordHash: "integration-test-not-a-credential",
    role,
    status: "ACTIVE",
    tenantId,
  });
  createdUserIds.add(user._id.toString());
  return user;
};

const cleanupFixtures = async (): Promise<void> => {
  if (!canRun || !isDatabaseConnected()) return;

  const conversationIds = [...createdConversationIds];
  if (conversationIds.length > 0) {
    await LiveChatMessageModel.deleteMany({ conversationId: { $in: conversationIds } });
    await LiveChatConversationModel.deleteMany({ _id: { $in: conversationIds } });
  }
  if (createdUserIds.size > 0) {
    await UserModel.deleteMany({ _id: { $in: [...createdUserIds] } });
  }
  if (createdTenantIds.size > 0) {
    await TenantModel.deleteMany({ _id: { $in: [...createdTenantIds] } });
  }
};

before(async () => {
  if (!canRun) return;

  // Mongoose would otherwise create indexes on connect. This suite must
  // leave the database schema exactly as it found it.
  const base = (
    LiveChatConversationModel as unknown as {
      base: { set: (key: string, value: unknown) => void };
    }
  ).base;
  base.set("autoIndex", false);

  await connectDatabase(rawUri as string);

  const actualDatabase = TenantModel.db.name;
  if (actualDatabase !== EXPECTED_DATABASE) {
    await disconnectDatabase();
    throw new Error(
      `Refusing to run: connected database is "${actualDatabase}", expected "${EXPECTED_DATABASE}"`,
    );
  }

  const indexCheck = await verifyActiveIndex();
  if (!indexCheck.ok) {
    await disconnectDatabase();
    throw new Error(
      `Refusing to run: ${indexCheck.error ?? "the active-conversation unique index is missing"}`,
    );
  }
});

after(async () => {
  await cleanupFixtures();
  if (isDatabaseConnected()) await disconnectDatabase();
});

// This guard never connects. It fails closed when the URI is present but
// points somewhere other than the disposable test database.
test("integration database guard", { skip: !isConfigured }, () => {
  assert.equal(
    uriDatabase,
    EXPECTED_DATABASE,
    `MONGODB_URI must target the "${EXPECTED_DATABASE}" database`,
  );
});

test("a live chat is created once and resumed", { skip: integrationSkip }, async () => {
  const tenant = await makeTenant("create");
  const tenantId = tenant._id.toString();
  const customerUser = await makeUser(tenantId, "CUSTOMER", "create-customer");
  const customer = actor(tenantId, customerUser._id.toString(), "CUSTOMER");

  const first = await requestLiveChat(customer, { message: "Integration hello" });
  assert.equal(first.ok, true);
  const id = trackConversation(first.conversation?.id);
  assert.equal(first.conversation?.status, "WAITING");
  assert.equal(first.conversation?.messages.length, 1);

  const resumed = await requestLiveChat(customer, {});
  assert.equal(resumed.ok, true);
  assert.equal(resumed.conversation?.id, id);
  assert.equal(resumed.conversation?.messages.length, 1);

  assert.equal(
    await LiveChatConversationModel.countDocuments({
      tenantId,
      customerId: customerUser._id,
      activeKey: "ACTIVE",
    }),
    1,
  );
});

test("concurrent requests from two tabs create one active conversation", { skip: integrationSkip }, async () => {
  const tenant = await makeTenant("concurrent");
  const tenantId = tenant._id.toString();
  const customerUser = await makeUser(tenantId, "CUSTOMER", "concurrent-customer");
  const customer = actor(tenantId, customerUser._id.toString(), "CUSTOMER");

  const [first, second] = await Promise.all([
    requestLiveChat(customer, { message: "From tab one" }),
    requestLiveChat(customer, { message: "From tab two" }),
  ]);

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(first.conversation?.id, second.conversation?.id);
  trackConversation(first.conversation?.id);

  assert.equal(
    await LiveChatConversationModel.countDocuments({
      tenantId,
      customerId: customerUser._id,
      status: { $in: ["WAITING", "ASSIGNED"] },
    }),
    1,
  );
  assert.equal(
    await LiveChatConversationModel.countDocuments({
      tenantId,
      customerId: customerUser._id,
    }),
    1,
  );
});

test("simultaneous accepts produce exactly one winner", { skip: integrationSkip }, async () => {
  const tenant = await makeTenant("accept");
  const tenantId = tenant._id.toString();
  const customerUser = await makeUser(tenantId, "CUSTOMER", "accept-customer");
  const agentOneUser = await makeUser(tenantId, "AGENT", "accept-agent-one");
  const agentTwoUser = await makeUser(tenantId, "AGENT", "accept-agent-two");
  const customer = actor(tenantId, customerUser._id.toString(), "CUSTOMER");
  const agentOne = actor(tenantId, agentOneUser._id.toString(), "AGENT");
  const agentTwo = actor(tenantId, agentTwoUser._id.toString(), "AGENT");

  const started = await requestLiveChat(customer, { message: "Pick one" });
  const id = trackConversation(started.conversation?.id);

  const [first, second] = await Promise.all([
    acceptLiveChat(agentOne, id),
    acceptLiveChat(agentTwo, id),
  ]);

  const winners = [first, second].filter((result) => result.ok);
  const losers = [first, second].filter((result) => !result.ok);
  assert.equal(winners.length, 1);
  assert.equal(losers.length, 1);
  assert.equal(losers[0]?.error, "already_assigned");
  assert.ok(losers[0]?.assignedAgentName);

  const stored = await LiveChatConversationModel.findById(id);
  assert.equal(stored?.status, "ASSIGNED");
  const winnerId = stored?.assignedAgentId?.toString();
  assert.ok(winnerId);
  const winnerName =
    winnerId === agentOneUser._id.toString() ? agentOneUser.name : agentTwoUser.name;
  assert.equal(losers[0]?.assignedAgentName, winnerName);
});

test("customer and assigned agent exchange persistent ordered messages", { skip: integrationSkip }, async () => {
  const tenant = await makeTenant("messages");
  const tenantId = tenant._id.toString();
  const customerUser = await makeUser(tenantId, "CUSTOMER", "messages-customer");
  const agentUser = await makeUser(tenantId, "AGENT", "messages-agent");
  const customer = actor(tenantId, customerUser._id.toString(), "CUSTOMER");
  const agent = actor(tenantId, agentUser._id.toString(), "AGENT");

  const started = await requestLiveChat(customer, { message: "Opening message" });
  const id = trackConversation(started.conversation?.id);
  assert.equal((await acceptLiveChat(agent, id)).ok, true);

  assert.equal(
    (await postLiveChatMessage(customer, {
      conversationId: id,
      message: "From the customer",
      clientMessageId: randomUUID(),
    })).ok,
    true,
  );
  assert.equal(
    (await postLiveChatMessage(agent, {
      conversationId: id,
      message: "From the agent",
      clientMessageId: randomUUID(),
    })).ok,
    true,
  );

  const expected = ["Opening message", "From the customer", "From the agent"];
  const customerView = await openLiveChat(customer, id);
  const agentView = await openLiveChat(agent, id);
  assert.deepEqual(customerView.conversation?.messages.map((item) => item.message), expected);
  assert.deepEqual(agentView.conversation?.messages.map((item) => item.message), expected);
  assert.equal(await LiveChatMessageModel.countDocuments({ conversationId: id }), 3);
});

test("another tenant cannot open, accept or message a conversation", { skip: integrationSkip }, async () => {
  const tenant = await makeTenant("isolation-a");
  const otherTenant = await makeTenant("isolation-b");
  const tenantId = tenant._id.toString();
  const otherTenantId = otherTenant._id.toString();
  const customerUser = await makeUser(tenantId, "CUSTOMER", "isolation-customer");
  const otherCustomerUser = await makeUser(otherTenantId, "CUSTOMER", "isolation-other-customer");
  const otherAgentUser = await makeUser(otherTenantId, "AGENT", "isolation-other-agent");
  const customer = actor(tenantId, customerUser._id.toString(), "CUSTOMER");
  const otherCustomer = actor(
    otherTenantId,
    otherCustomerUser._id.toString(),
    "CUSTOMER",
  );
  const otherAgent = actor(otherTenantId, otherAgentUser._id.toString(), "AGENT");

  const started = await requestLiveChat(customer, { message: "Tenant A only" });
  const id = trackConversation(started.conversation?.id);

  assert.equal((await openLiveChat(otherCustomer, id)).error, "not_found");
  assert.equal((await acceptLiveChat(otherAgent, id)).error, "not_found");
  assert.equal(
    (await postLiveChatMessage(otherCustomer, {
      conversationId: id,
      message: "cross tenant",
      clientMessageId: randomUUID(),
    })).error,
    "not_found",
  );
  assert.equal(await LiveChatMessageModel.countDocuments({ conversationId: id }), 1);
});

test("unauthorized participants are denied and write no message", { skip: integrationSkip }, async () => {
  const tenant = await makeTenant("denied");
  const tenantId = tenant._id.toString();
  const customerUser = await makeUser(tenantId, "CUSTOMER", "denied-customer");
  const otherCustomerUser = await makeUser(tenantId, "CUSTOMER", "denied-other-customer");
  const agentUser = await makeUser(tenantId, "AGENT", "denied-agent");
  const otherAgentUser = await makeUser(tenantId, "AGENT", "denied-other-agent");
  const customer = actor(tenantId, customerUser._id.toString(), "CUSTOMER");
  const otherCustomer = actor(tenantId, otherCustomerUser._id.toString(), "CUSTOMER");
  const agent = actor(tenantId, agentUser._id.toString(), "AGENT");
  const otherAgent = actor(tenantId, otherAgentUser._id.toString(), "AGENT");

  const started = await requestLiveChat(customer, { message: "Private" });
  const id = trackConversation(started.conversation?.id);

  assert.equal((await openLiveChat(otherCustomer, id)).error, "forbidden");
  assert.equal((await acceptLiveChat(customer, id)).error, "forbidden");
  assert.equal(
    (await postLiveChatMessage(otherAgent, {
      conversationId: id,
      message: "not assigned",
      clientMessageId: randomUUID(),
    })).error,
    "forbidden",
  );
  assert.equal((await requestLiveChat(agent, { message: "agents cannot ask" })).error, "forbidden");
  assert.equal(await LiveChatMessageModel.countDocuments({ conversationId: id }), 1);
});

test("ending clears the active guard, blocks messages and empties the queue", { skip: integrationSkip }, async () => {
  const tenant = await makeTenant("end");
  const tenantId = tenant._id.toString();
  const customerUser = await makeUser(tenantId, "CUSTOMER", "end-customer");
  const agentUser = await makeUser(tenantId, "AGENT", "end-agent");
  const customer = actor(tenantId, customerUser._id.toString(), "CUSTOMER");
  const agent = actor(tenantId, agentUser._id.toString(), "AGENT");

  const started = await requestLiveChat(customer, { message: "End me" });
  const id = trackConversation(started.conversation?.id);
  assert.equal((await acceptLiveChat(agent, id)).ok, true);
  assert.equal((await endLiveChat(agent, id)).ok, true);

  const stored = await LiveChatConversationModel.findById(id);
  assert.equal(stored?.status, "ENDED");
  assert.equal(stored?.activeKey, null);

  assert.equal(
    (await postLiveChatMessage(agent, {
      conversationId: id,
      message: "too late",
      clientMessageId: randomUUID(),
    })).error,
    "ended",
  );

  const sync = await syncAgentLiveChats(agent);
  assert.equal(sync.ok, true);
  assert.equal(sync.waiting?.some((item) => item.id === id), false);
  assert.equal(sync.assigned?.some((item) => item.id === id), false);
});

test("customer and agent restore the same conversation after reconnect", { skip: integrationSkip }, async () => {
  const tenant = await makeTenant("restore");
  const tenantId = tenant._id.toString();
  const customerUser = await makeUser(tenantId, "CUSTOMER", "restore-customer");
  const agentUser = await makeUser(tenantId, "AGENT", "restore-agent");
  const customer = actor(tenantId, customerUser._id.toString(), "CUSTOMER");
  const agent = actor(tenantId, agentUser._id.toString(), "AGENT");

  const started = await requestLiveChat(customer, { message: "Restore me" });
  const id = trackConversation(started.conversation?.id);
  assert.equal((await acceptLiveChat(agent, id)).ok, true);
  assert.equal(
    (await postLiveChatMessage(customer, {
      conversationId: id,
      message: "Still here",
      clientMessageId: randomUUID(),
    })).ok,
    true,
  );

  const resumed = await requestLiveChat(customer, {});
  assert.equal(resumed.conversation?.id, id);
  assert.equal(resumed.conversation?.status, "ASSIGNED");
  assert.deepEqual(
    resumed.conversation?.messages.map((item) => item.message),
    ["Restore me", "Still here"],
  );

  const sync = await syncAgentLiveChats(agent);
  assert.equal(sync.assigned?.some((item) => item.id === id), true);
  const opened = await openLiveChat(agent, id);
  assert.equal(opened.ok, true);
  assert.deepEqual(
    opened.conversation?.messages.map((item) => item.message),
    ["Restore me", "Still here"],
  );
});

test("live chat never creates tickets or ticket comments", { skip: integrationSkip }, async () => {
  const tenant = await makeTenant("noticket");
  const tenantId = tenant._id.toString();
  const customerUser = await makeUser(tenantId, "CUSTOMER", "noticket-customer");
  const agentUser = await makeUser(tenantId, "AGENT", "noticket-agent");
  const customer = actor(tenantId, customerUser._id.toString(), "CUSTOMER");
  const agent = actor(tenantId, agentUser._id.toString(), "AGENT");

  const ticketsBefore = await TicketModel.countDocuments({ tenantId });
  const commentsBefore = await CommentModel.countDocuments({ tenantId });

  const started = await requestLiveChat(customer, { message: "No ticket please" });
  const id = trackConversation(started.conversation?.id);
  assert.equal((await acceptLiveChat(agent, id)).ok, true);
  assert.equal(
    (await postLiveChatMessage(agent, {
      conversationId: id,
      message: "Reply without a ticket",
      clientMessageId: randomUUID(),
    })).ok,
    true,
  );
  assert.equal((await endLiveChat(customer, id)).ok, true);

  assert.equal(await TicketModel.countDocuments({ tenantId }), ticketsBefore);
  assert.equal(await CommentModel.countDocuments({ tenantId }), commentsBefore);
});
