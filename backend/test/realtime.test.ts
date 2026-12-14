import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { createSocketToken } from "@crm/auth";
import { ActivityModel, CommentModel, TenantModel, TicketModel, UserModel } from "@crm/database";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import type { ServerToClientEvents, ClientToServerEvents, SubscriptionResult } from "@crm/contracts";
import { createTicket } from "../src/services/ticket.service.js";
import { createComment } from "../src/services/comment.service.js";
import {
  disconnectUser,
  publishDirectoryChanged,
  publishTicketAssigned,
  publishTicketEvent,
} from "../src/realtime/publisher.js";
import {
  clearRealtimeServer,
  createRealtimeServer,
  normalizeOrigins,
} from "../src/realtime/realtime-server.js";
import { registerSocketAuth } from "../src/realtime/socket-auth.js";
import { registerSocketSubscriptions } from "../src/realtime/socket-subscriptions.js";
import { ticketCustomerRoom, ticketStaffRoom, tenantStaffRoom, userRoom } from "../src/realtime/room-names.js";
import { TEST_JWT_SECRET } from "./helpers.js";

type Role = "ADMIN" | "AGENT" | "CUSTOMER" | "SUPER_ADMIN";
type TestSocket = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

const tenantId = "64b7f0c2a1b3c4d5e6f78901";
const adminId = "64b7f0c2a1b3c4d5e6f78902";
const agentId = "64b7f0c2a1b3c4d5e6f78903";
const customerId = "64b7f0c2a1b3c4d5e6f78905";
const otherCustomerId = "64b7f0c2a1b3c4d5e6f78906";
const otherAgentId = "64b7f0c2a1b3c4d5e6f78904";
const ticketId = "64b7f0c2a1b3c4d5e6f78907";

const objectId = (value: string) => ({ toString: () => value });

const userDoc = (id: string, role: Role, extra: Record<string, unknown> = {}) => ({
  _id: objectId(id),
  name: "Test " + role,
  email: role.toLowerCase() + "@example.com",
  role,
  status: "ACTIVE",
  tenantId: objectId(tenantId),
  ...extra,
});

const tenantDoc = () => ({ _id: objectId(tenantId), name: "Acme", slug: "acme", status: "ACTIVE" });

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

const commentDoc = (overrides: Record<string, unknown> = {}) => ({
  _id: objectId("64b7f0c2a1b3c4d5e6f78908"),
  tenantId: objectId(tenantId),
  ticketId: objectId(ticketId),
  authorId: objectId(adminId),
  body: "Hello",
  visibility: "PUBLIC",
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

const mockUsers = (t: TestContext, ...users: Array<[string, Role]>) => {
  t.mock.method(UserModel, "findById", async (id: string) => {
    const match = users.find(([userId]) => userId === id);
    return match ? userDoc(match[0], match[1]) : null;
  });
  t.mock.method(TenantModel, "findById", async () => tenantDoc());
};

const startRealtime = async (t: TestContext) => {
  const httpServer = createServer();
  const io = createRealtimeServer(httpServer, "http://localhost:3000");
  registerSocketAuth(io, { jwtSecret: TEST_JWT_SECRET });
  registerSocketSubscriptions(io);
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  const { port } = httpServer.address() as AddressInfo;

  t.after(async () => {
    io.disconnectSockets(true);
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
    clearRealtimeServer();
  });

  return { io, url: "http://127.0.0.1:" + port };
};

const connectClient = (url: string, token?: string): TestSocket => {
  const client: TestSocket = ioClient(url, {
    transports: ["websocket"],
    reconnection: false,
    auth: token === undefined ? {} : { token },
  });
  return client;
};

const waitForConnectResult = (client: TestSocket): Promise<string> =>
  new Promise((resolve) => {
    client.once("connect", () => resolve("connected"));
    client.once("connect_error", (error) => resolve("error:" + error.message));
  });

const waitForEvent = <E extends keyof ServerToClientEvents>(
  client: TestSocket,
  event: E,
  timeoutMs = 2000,
): Promise<Parameters<ServerToClientEvents[E]>[0]> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout waiting for " + String(event))), timeoutMs);
    client.once(event as never, ((payload: never) => {
      clearTimeout(timer);
      resolve(payload);
    }) as never);
  });

const expectNoEvent = <E extends keyof ServerToClientEvents>(
  client: TestSocket,
  event: E,
  waitMs = 300,
): Promise<void> =>
  new Promise((resolve, reject) => {
    const onEvent = () => reject(new Error("unexpected " + String(event)));
    client.once(event as never, onEvent as never);
    setTimeout(() => {
      client.off(event as never, onEvent as never);
      resolve();
    }, waitMs);
  });

const subscribe = (client: TestSocket, ticket: string): Promise<SubscriptionResult> =>
  new Promise((resolve) => client.emit("ticket:subscribe", { ticketId: ticket }, resolve));

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const socketToken = (userId: string, role: Role) =>
  createSocketToken(
    role === "SUPER_ADMIN" ? { userId, role } : { userId, role, tenantId },
    TEST_JWT_SECRET,
  );

const base64url = (value: string) => Buffer.from(value).toString("base64url");

const signJwt = (payload: Record<string, unknown>): string => {
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64url(JSON.stringify(payload));
  const signature = createHmac("sha256", TEST_JWT_SECRET)
    .update(header + "." + body)
    .digest("base64url");
  return header + "." + body + "." + signature;
};

// ---------------------------------------------------------------- Handshake auth

test("rejects a socket connection without a credential", async (t) => {
  const { url } = await startRealtime(t);
  const client = connectClient(url);
  t.after(() => client.close());
  assert.equal(await waitForConnectResult(client), "error:unauthorized");
});

test("rejects an invalid socket credential", async (t) => {
  const { url } = await startRealtime(t);
  const client = connectClient(url, "not-a-token");
  t.after(() => client.close());
  assert.equal(await waitForConnectResult(client), "error:unauthorized");
});

test("rejects an expired socket credential", async (t) => {
  const { url } = await startRealtime(t);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const expired = signJwt({
    sub: adminId,
    role: "ADMIN",
    tenantId,
    tokenType: "socket",
    aud: "crm-socket",
    iat: nowSeconds - 120,
    exp: nowSeconds - 60,
  });
  const client = connectClient(url, expired);
  t.after(() => client.close());
  assert.equal(await waitForConnectResult(client), "error:unauthorized");
});

test("rejects a deactivated user even with a valid credential", async (t) => {
  const { url } = await startRealtime(t);
  t.mock.method(UserModel, "findById", async () => userDoc(adminId, "ADMIN", { status: "SUSPENDED" }));
  t.mock.method(TenantModel, "findById", async () => tenantDoc());

  const client = connectClient(url, await socketToken(adminId, "ADMIN"));
  t.after(() => client.close());
  assert.equal(await waitForConnectResult(client), "error:unauthorized");
});

test("rejects a credential whose role no longer matches the database", async (t) => {
  const { url } = await startRealtime(t);
  t.mock.method(UserModel, "findById", async () => userDoc(adminId, "AGENT"));
  t.mock.method(TenantModel, "findById", async () => tenantDoc());

  const client = connectClient(url, await socketToken(adminId, "ADMIN"));
  t.after(() => client.close());
  assert.equal(await waitForConnectResult(client), "error:unauthorized");
});

test("accepts a valid credential and joins only server-controlled rooms", async (t) => {
  const { io, url } = await startRealtime(t);
  mockUsers(t, [adminId, "ADMIN"]);

  const client = connectClient(url, await socketToken(adminId, "ADMIN"));
  t.after(() => client.close());
  // Attach before awaiting the connect event: both packets arrive together.
  const ready = waitForEvent(client, "connection:ready");
  assert.equal(await waitForConnectResult(client), "connected");
  const readyPayload = await ready;
  const ready2 = readyPayload;
  assert.equal(ready2.userId, adminId);
  assert.equal(ready2.role, "ADMIN");
  assert.equal(ready2.tenantId, tenantId);

  assert.equal((await io.in(userRoom(adminId)).fetchSockets()).length, 1);
  assert.equal((await io.in(tenantStaffRoom(tenantId)).fetchSockets()).length, 1);
});

// ---------------------------------------------------------- Subscription access

test("a customer can subscribe only to their own ticket", async (t) => {
  const { io, url } = await startRealtime(t);
  mockUsers(t, [customerId, "CUSTOMER"]);
  let visibleTicket: Record<string, unknown> = ticketDoc();
  let filter: Record<string, unknown> | undefined;
  t.mock.method(TicketModel, "findOne", (value: Record<string, unknown>) => {
    filter = value;
    return Promise.resolve(visibleTicket);
  });

  const client = connectClient(url, await socketToken(customerId, "CUSTOMER"));
  t.after(() => client.close());
  await waitForConnectResult(client);

  const own = await subscribe(client, ticketId);
  assert.equal(own.ok, true);
  assert.equal(filter?.tenantId, tenantId);
  assert.equal((await io.in(ticketCustomerRoom(ticketId)).fetchSockets()).length, 1);
  assert.equal((await io.in(ticketStaffRoom(ticketId)).fetchSockets()).length, 0);

  visibleTicket = ticketDoc({ customerId: objectId(otherCustomerId) });
  const other = await subscribe(client, "64b7f0c2a1b3c4d5e6f78909");
  assert.equal(other.ok, false);
  assert.equal(other.error, "forbidden");
});

test("an agent can subscribe only to assigned tickets", async (t) => {
  const { url } = await startRealtime(t);
  mockUsers(t, [agentId, "AGENT"]);
  let current: Record<string, unknown> = ticketDoc({ assignedAgentId: objectId(agentId) });
  t.mock.method(TicketModel, "findOne", () => Promise.resolve(current));

  const client = connectClient(url, await socketToken(agentId, "AGENT"));
  t.after(() => client.close());
  await waitForConnectResult(client);

  assert.equal((await subscribe(client, ticketId)).ok, true);

  current = ticketDoc();
  const unassigned = await subscribe(client, "64b7f0c2a1b3c4d5e6f78909");
  assert.equal(unassigned.ok, false);
  assert.equal(unassigned.error, "forbidden");
});

test("a malformed ticket id is rejected", async (t) => {
  const { url } = await startRealtime(t);
  mockUsers(t, [customerId, "CUSTOMER"]);
  const client = connectClient(url, await socketToken(customerId, "CUSTOMER"));
  t.after(() => client.close());
  await waitForConnectResult(client);

  const result = await subscribe(client, "not-an-id");
  assert.equal(result.ok, false);
  assert.equal(result.error, "invalid_ticket");
});

// ------------------------------------------------------------- Event delivery

test("internal notes reach staff sockets but never customer sockets", async (t) => {
  const { url } = await startRealtime(t);
  mockUsers(t, [adminId, "ADMIN"], [customerId, "CUSTOMER"]);
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  t.mock.method(CommentModel, "create", async (data: Record<string, unknown>) => commentDoc(data));
  t.mock.method(UserModel, "findOne", () => ({ select: async () => userDoc(adminId, "ADMIN") }));

  const admin = connectClient(url, await socketToken(adminId, "ADMIN"));
  const customer = connectClient(url, await socketToken(customerId, "CUSTOMER"));
  t.after(() => {
    admin.close();
    customer.close();
  });
  await Promise.all([waitForConnectResult(admin), waitForConnectResult(customer)]);
  assert.equal((await subscribe(admin, ticketId)).ok, true);
  assert.equal((await subscribe(customer, ticketId)).ok, true);

  const adminEvent = waitForEvent(admin, "comment:created");
  const customerSilence = expectNoEvent(customer, "comment:created");
  await createComment(
    { userId: adminId, role: "ADMIN", tenantId },
    ticketId,
    { body: "Internal detail", visibility: "INTERNAL" },
  );
  const delivered = await adminEvent;
  assert.equal(delivered.visibility, "INTERNAL");
  assert.equal(delivered.body, "Internal detail");
  await customerSilence;
});

test("public comments reach staff and the owning customer", async (t) => {
  const { url } = await startRealtime(t);
  mockUsers(t, [adminId, "ADMIN"], [customerId, "CUSTOMER"]);
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  t.mock.method(CommentModel, "create", async (data: Record<string, unknown>) => commentDoc(data));
  t.mock.method(UserModel, "findOne", () => ({ select: async () => userDoc(customerId, "CUSTOMER") }));

  const admin = connectClient(url, await socketToken(adminId, "ADMIN"));
  const customer = connectClient(url, await socketToken(customerId, "CUSTOMER"));
  t.after(() => {
    admin.close();
    customer.close();
  });
  await Promise.all([waitForConnectResult(admin), waitForConnectResult(customer)]);
  await subscribe(admin, ticketId);
  await subscribe(customer, ticketId);

  const adminEvent = waitForEvent(admin, "comment:created");
  const customerEvent = waitForEvent(customer, "comment:created");
  await createComment(
    { userId: customerId, role: "CUSTOMER", tenantId },
    ticketId,
    { body: "Thanks for the help" },
  );
  assert.equal((await adminEvent).visibility, "PUBLIC");
  assert.equal((await customerEvent).visibility, "PUBLIC");
});

// ------------------------------------------------------- Event emission gating

test("ticket events are emitted only after a successful database write", async (t) => {
  const { url } = await startRealtime(t);
  mockUsers(t, [adminId, "ADMIN"]);
  t.mock.method(UserModel, "findOne", async () => userDoc(customerId, "CUSTOMER"));
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => data);
  let createTicketImpl = async (data: Record<string, unknown>) =>
    ticketDoc({ customerId: data.customerId });
  t.mock.method(TicketModel, "create", (data: Record<string, unknown>) => createTicketImpl(data));

  const admin = connectClient(url, await socketToken(adminId, "ADMIN"));
  t.after(() => admin.close());
  await waitForConnectResult(admin);

  const event = waitForEvent(admin, "ticket:created");
  await createTicket(
    { userId: adminId, role: "ADMIN", tenantId },
    { subject: "Printer is broken", description: "It does not turn on.", customerId },
  );
  assert.equal((await event).ticketId, ticketId);

  // A failed database write must not produce a success event.
  createTicketImpl = async () => {
    throw new Error("database down");
  };
  const silence = expectNoEvent(admin, "ticket:created");
  await assert.rejects(() =>
    createTicket(
      { userId: adminId, role: "ADMIN", tenantId },
      { subject: "Printer is broken", description: "It does not turn on.", customerId },
    ),
  );
  await silence;
});

// ------------------------------------------------------ Deactivation and cleanup

test("a deactivated user is disconnected from realtime", async (t) => {
  const { url } = await startRealtime(t);
  mockUsers(t, [adminId, "ADMIN"]);

  const admin = connectClient(url, await socketToken(adminId, "ADMIN"));
  t.after(() => admin.close());
  await waitForConnectResult(admin);

  const disconnected = new Promise<void>((resolve) => admin.once("disconnect", () => resolve()));
  disconnectUser(adminId);
  await disconnected;
  assert.equal(admin.connected, false);
});

test("rooms are released when a client disconnects", async (t) => {
  const { io, url } = await startRealtime(t);
  mockUsers(t, [adminId, "ADMIN"]);
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());

  const admin = connectClient(url, await socketToken(adminId, "ADMIN"));
  await waitForConnectResult(admin);
  assert.equal((await subscribe(admin, ticketId)).ok, true);
  assert.equal((await io.in(ticketStaffRoom(ticketId)).fetchSockets()).length, 1);

  admin.disconnect();
  await wait(100);
  assert.equal((await io.in(ticketStaffRoom(ticketId)).fetchSockets()).length, 0);
  assert.equal((await io.in(userRoom(adminId)).fetchSockets()).length, 0);
});




// ------------------------------------------------- Realtime fan-out and privacy

test("ticket events reach the owning customer and assigned agent without a subscription", async (t) => {
  const { url } = await startRealtime(t);
  mockUsers(t, [customerId, "CUSTOMER"], [agentId, "AGENT"]);

  const customer = connectClient(url, await socketToken(customerId, "CUSTOMER"));
  const agent = connectClient(url, await socketToken(agentId, "AGENT"));
  t.after(() => {
    customer.close();
    agent.close();
  });
  await Promise.all([waitForConnectResult(customer), waitForConnectResult(agent)]);

  const ticket = ticketDoc({ assignedAgentId: objectId(agentId) });
  const customerEvent = waitForEvent(customer, "ticket:priority_changed");
  const agentEvent = waitForEvent(agent, "ticket:priority_changed");
  publishTicketEvent(ticket, "ticket:priority_changed", {
    changedFields: ["priority"],
    priority: "HIGH",
  });

  assert.equal((await customerEvent).priority, "HIGH");
  assert.equal((await agentEvent).priority, "HIGH");
});

test("assignment notifies the new agent and refreshes the previous agent", async (t) => {
  const { url } = await startRealtime(t);
  mockUsers(t, [agentId, "AGENT"], [otherAgentId, "AGENT"]);

  const newAgent = connectClient(url, await socketToken(agentId, "AGENT"));
  const oldAgent = connectClient(url, await socketToken(otherAgentId, "AGENT"));
  t.after(() => {
    newAgent.close();
    oldAgent.close();
  });
  await Promise.all([waitForConnectResult(newAgent), waitForConnectResult(oldAgent)]);

  const newTicketEvent = waitForEvent(newAgent, "ticket:assigned");
  const oldTicketEvent = waitForEvent(oldAgent, "ticket:assigned");
  const newNotification = waitForEvent(newAgent, "notification:new");
  const oldSilence = expectNoEvent(oldAgent, "notification:new");

  publishTicketAssigned(
    ticketDoc({ assignedAgentId: objectId(agentId) }),
    agentId,
    otherAgentId,
  );

  assert.equal((await newTicketEvent).ticketId, ticketId);
  assert.equal((await oldTicketEvent).ticketId, ticketId);
  assert.equal((await newNotification).type, "TICKET_ASSIGNED");
  await oldSilence;
});

test("one assignment produces one notification", async (t) => {
  const { url } = await startRealtime(t);
  mockUsers(t, [agentId, "AGENT"]);

  const agent = connectClient(url, await socketToken(agentId, "AGENT"));
  t.after(() => agent.close());
  await waitForConnectResult(agent);

  const ids: string[] = [];
  const onNotification = (payload: { id: string }) => ids.push(payload.id);
  agent.on("notification:new", onNotification);
  publishTicketAssigned(ticketDoc({ assignedAgentId: objectId(agentId) }), agentId);
  await wait(300);
  agent.off("notification:new", onNotification);

  assert.equal(ids.length, 1);
});

test("directory changes stay inside the tenant and never include the record", async (t) => {
  const { url } = await startRealtime(t);
  const otherTenantId = "64b7f0c2a1b3c4d5e6f78910";
  const otherAdminId = "64b7f0c2a1b3c4d5e6f78911";

  t.mock.method(UserModel, "findById", async (id: string) => {
    if (id === adminId) return userDoc(adminId, "ADMIN");
    if (id === otherAdminId) {
      return userDoc(otherAdminId, "ADMIN", { tenantId: objectId(otherTenantId) });
    }
    if (id === customerId) return userDoc(customerId, "CUSTOMER");
    return null;
  });
  t.mock.method(TenantModel, "findById", async (id: string) =>
    id === otherTenantId
      ? { _id: objectId(otherTenantId), name: "Other", slug: "other", status: "ACTIVE" }
      : tenantDoc(),
  );

  const admin = connectClient(url, await socketToken(adminId, "ADMIN"));
  const otherAdmin = connectClient(url, await socketToken(otherAdminId, "ADMIN"));
  const customer = connectClient(url, await socketToken(customerId, "CUSTOMER"));
  t.after(() => {
    admin.close();
    otherAdmin.close();
    customer.close();
  });
  await Promise.all([
    waitForConnectResult(admin),
    waitForConnectResult(otherAdmin),
    waitForConnectResult(customer),
  ]);

  const adminEvent = waitForEvent(admin, "directory:changed");
  const tenantSilence = expectNoEvent(otherAdmin, "directory:changed");
  const customerSilence = expectNoEvent(customer, "directory:changed");
  publishDirectoryChanged(tenantId, "customer", "created", customerId);

  const payload = await adminEvent;
  assert.equal(payload.resource, "customer");
  assert.equal(payload.action, "created");
  assert.equal(payload.id, customerId);
  assert.deepEqual(Object.keys(payload).sort(), ["action", "id", "resource", "timestamp"]);
  await Promise.all([tenantSilence, customerSilence]);
});
test("reassignment revokes the previous agent's ticket room", async (t) => {
  const { io, url } = await startRealtime(t);
  mockUsers(t, [otherAgentId, "AGENT"]);
  t.mock.method(TicketModel, "findOne", async () =>
    ticketDoc({ assignedAgentId: objectId(otherAgentId) }),
  );

  const oldAgent = connectClient(url, await socketToken(otherAgentId, "AGENT"));
  t.after(() => oldAgent.close());
  await waitForConnectResult(oldAgent);
  assert.equal((await subscribe(oldAgent, ticketId)).ok, true);
  assert.equal((await io.in(ticketStaffRoom(ticketId)).fetchSockets()).length, 1);

  publishTicketAssigned(ticketDoc({ assignedAgentId: objectId(agentId) }), agentId, otherAgentId);
  await wait(50);

  assert.equal((await io.in(ticketStaffRoom(ticketId)).fetchSockets()).length, 0);
});
// --------------------------------------------------------------- Browser CORS

test("normalizes configured origins", () => {
  assert.deepEqual(
    normalizeOrigins([
      " https://app.example.com/ ",
      "https://app.example.com",
      "",
      "http://localhost:3000",
    ]),
    ["https://app.example.com", "http://localhost:3000"],
  );
});

test("the socket handshake allows every configured origin and rejects others", async (t) => {
  const httpServer = createServer();
  // The trailing slash must not prevent the origin from matching.
  const io = createRealtimeServer(httpServer, [
    "https://app.example.com/",
    "https://admin.example.com",
  ]);
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  const { port } = httpServer.address() as AddressInfo;
  t.after(async () => {
    io.disconnectSockets(true);
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
    clearRealtimeServer();
  });

  const handshake = (origin?: string) =>
    fetch("http://127.0.0.1:" + port + "/socket.io/?EIO=4&transport=polling", {
      headers: origin === undefined ? {} : { origin },
    });

  const first = await handshake("https://app.example.com");
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("access-control-allow-origin"), "https://app.example.com");
  await first.body?.cancel();

  const second = await handshake("https://admin.example.com");
  assert.equal(second.status, 200);
  assert.equal(second.headers.get("access-control-allow-origin"), "https://admin.example.com");
  await second.body?.cancel();

  const rejected = await handshake("https://evil.example.com");
  assert.equal(rejected.status, 403);
  await rejected.body?.cancel();
});