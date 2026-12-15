import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { createSocketToken } from "@crm/auth";
import {
  CommentModel,
  LiveChatAttachmentModel,
  LiveChatConversationModel,
  LiveChatMessageModel,
  TenantModel,
  TicketModel,
  UserModel,
  planActiveKeyBackfill,
  validateActiveIndex,
} from "@crm/database";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import type {
  ClientToServerEvents,
  LiveChatAcceptResult,
  LiveChatEndResult,
  LiveChatMessageResult,
  LiveChatOpenResult,
  LiveChatRequestResult,
  LiveChatSyncResult,
  ServerToClientEvents,
} from "@crm/contracts";
import { createRealtimeServer, clearRealtimeServer } from "../src/realtime/realtime-server.js";
import { registerSocketAuth } from "../src/realtime/socket-auth.js";
import { registerSocketSubscriptions } from "../src/realtime/socket-subscriptions.js";
import { registerLiveChatHandlers } from "../src/realtime/livechat.js";
import { liveChatRoom, tenantAgentsRoom, userRoom } from "../src/realtime/room-names.js";
import { TEST_JWT_SECRET } from "./helpers.js";

type Role = "ADMIN" | "AGENT" | "CUSTOMER" | "SUPER_ADMIN";
type TestSocket = ClientSocket<ServerToClientEvents, ClientToServerEvents>;
type AnyDoc = Record<string, any>;

const tenantId = "64b7f0c2a1b3c4d5e6f78901";
const otherTenantId = "64b7f0c2a1b3c4d5e6f78902";
const customerId = "64b7f0c2a1b3c4d5e6f78903";
const agentId = "64b7f0c2a1b3c4d5e6f78904";
const agent2Id = "64b7f0c2a1b3c4d5e6f78905";
const otherAgentId = "64b7f0c2a1b3c4d5e6f78906";
const otherCustomerId = "64b7f0c2a1b3c4d5e6f78907";
const conversationId = "64b7f0c2a1b3c4d5e6f78908";
const adminId = "64b7f0c2a1b3c4d5e6f78909";

const objectId = (value: string) => ({ toString: () => value });
const asId = (value: unknown): string => String(value);

let idCounter = 0;
const nextId = (prefix: string): string => {
  idCounter += 1;
  const suffix = String(idCounter).padStart(4, "0");
  return `64b7f0c2a1b3c4d5e6f${prefix}${suffix}`.slice(0, 24);
};

const userDoc = (
  id: string,
  role: Role,
  tenant: string | undefined,
  extra: Record<string, unknown> = {},
) => ({
  _id: objectId(id),
  name: "Test " + role,
  email: role.toLowerCase() + "@example.com",
  role,
  status: "ACTIVE",
  ...(tenant === undefined ? {} : { tenantId: objectId(tenant) }),
  ...extra,
});

const tenantDoc = (id: string) => ({ _id: objectId(id), name: "Tenant", slug: id, status: "ACTIVE" });

const conversationDoc = (overrides: AnyDoc = {}) => {
  const id = (overrides._id as string | undefined) ?? conversationId;
  return {
    _id: objectId(id),
    tenantId: objectId(tenantId),
    customerId: objectId(customerId),
    assignedAgentId: null,
    status: "WAITING",
    activeKey: "ACTIVE",
    acceptedAt: null,
    endedAt: null,
    lastMessageAt: new Date("2026-12-14T10:00:00.000Z"),
    createdAt: new Date("2026-12-14T10:00:00.000Z"),
    updatedAt: new Date("2026-12-14T10:00:00.000Z"),
    ...overrides,
  };
};

const messageDoc = (overrides: AnyDoc = {}) => ({
  _id: objectId(nextId("9")),
  conversationId: objectId(conversationId),
  tenantId: objectId(tenantId),
  senderId: objectId(customerId),
  senderRole: "CUSTOMER",
  message: "Hello",
  clientMessageId: null,
  deliveredAt: null,
  readAt: null,
  reactions: [],
  attachments: [],
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

const users: Record<string, AnyDoc> = {
  [customerId]: userDoc(customerId, "CUSTOMER", tenantId, {
    name: "Casey Customer",
    email: "casey@example.com",
  }),
  [agentId]: userDoc(agentId, "AGENT", tenantId, { name: "Alex Agent" }),
  [agent2Id]: userDoc(agent2Id, "AGENT", tenantId, { name: "Blake Agent" }),
  [otherAgentId]: userDoc(otherAgentId, "AGENT", otherTenantId, { name: "Other Agent" }),
  [otherCustomerId]: userDoc(otherCustomerId, "CUSTOMER", tenantId, { name: "Other Customer" }),
  [adminId]: userDoc(adminId, "ADMIN", tenantId, { name: "Avery Admin" }),
};

let userFindHook: ((id: string) => void) | undefined;

const mockUsers = (t: TestContext) => {
  userFindHook = undefined;
  t.mock.method(UserModel, "findById", async (id: string) => {
    userFindHook?.(id);
    return users[id] ?? null;
  });
  t.mock.method(UserModel, "find", async (filter: AnyDoc) => {
    const ids: unknown[] = filter?._id?.$in ?? [];
    return ids.map((id) => users[asId(id)]).filter((user) => user !== undefined);
  });
  t.mock.method(TenantModel, "findById", async (id: string) =>
    id === otherTenantId ? tenantDoc(otherTenantId) : tenantDoc(tenantId),
  );
};

const matchesConversation = (doc: AnyDoc, filter: AnyDoc): boolean => {
  if (Array.isArray(filter.$or)) {
    if (!filter.$or.some((branch: AnyDoc) => matchesConversation(doc, branch))) return false;
  }
  for (const [key, value] of Object.entries(filter)) {
    if (key === "$or") continue;
    if (key === "_id") {
      if (doc._id.toString() !== asId(value)) return false;
      continue;
    }
    if (key === "tenantId") {
      if (doc.tenantId.toString() !== asId(value)) return false;
      continue;
    }
    if (key === "customerId") {
      if (doc.customerId.toString() !== asId(value)) return false;
      continue;
    }
    if (key === "assignedAgentId") {
      if (value === null) {
        if (doc.assignedAgentId != null) return false;
      } else if (doc.assignedAgentId?.toString() !== asId(value)) return false;
      continue;
    }
    if (key === "activeKey") {
      if (value === null) {
        if (doc.activeKey != null) return false;
      } else if (doc.activeKey !== value) return false;
      continue;
    }
    if (key === "status") {
      if (typeof value === "string" && doc.status !== value) return false;
      if (value !== null && typeof value === "object") {
        const condition = value as AnyDoc;
        if (Array.isArray(condition.$in) && !condition.$in.includes(doc.status)) return false;
        if ("$ne" in condition && doc.status === condition.$ne) return false;
      }
    }
  }
  return true;
};

const matchesMessage = (message: AnyDoc, filter: AnyDoc): boolean => {
  for (const [key, value] of Object.entries(filter)) {
    if (key === "_id") {
      const ids = Array.isArray((value as AnyDoc)?.$in) ? (value as AnyDoc).$in : [value];
      if (!ids.some((id: unknown) => message._id.toString() === asId(id))) return false;
      continue;
    }
    if (key === "tenantId" || key === "conversationId" || key === "senderId") {
      if (value !== null && typeof value === "object" && "$ne" in (value as AnyDoc)) {
        if (message[key]?.toString() === asId((value as AnyDoc).$ne)) return false;
        continue;
      }
      if (message[key]?.toString() !== asId(value)) return false;
      continue;
    }
    if (key === "deliveredAt" || key === "readAt") {
      if (value === null && message[key] != null) return false;
      continue;
    }
    if (key === "clientMessageId") {
      if (message.clientMessageId !== value) return false;
      continue;
    }
    if (key === "message" && value instanceof RegExp) {
      if (!value.test(message.message)) return false;
      continue;
    }
    // Reaction element filters are exercised through updateOne below.
    if (key === "reactions") continue;
  }
  return true;
};

interface LiveChatDb {
  conversations: AnyDoc[];
  messages: AnyDoc[];
  attachments: AnyDoc[];
  ticketCreates: number;
  commentCreates: number;
  failNextMessageCreate: boolean;
  failMessageFind: boolean;
  beforeMessageCreate?: (data: AnyDoc) => void;
  beforeConversationUpdate?: (filter: AnyDoc, update: AnyDoc) => void;
  /** Gate consumed by the next requeue lookup to simulate slow database work. */
  requeueFindGate?: Promise<void>;
  /** Runs once after the next ASSIGNED -> WAITING requeue update. */
  afterRequeueUpdate?: () => Promise<void> | void;
}

const mockLiveChatDb = (t: TestContext): LiveChatDb => {
  const db: LiveChatDb = {
    conversations: [],
    messages: [],
    attachments: [],
    ticketCreates: 0,
    commentCreates: 0,
    failNextMessageCreate: false,
    failMessageFind: false,
  };

  t.mock.method(TicketModel, "create", async () => {
    db.ticketCreates += 1;
    return {};
  });
  t.mock.method(CommentModel, "create", async () => {
    db.commentCreates += 1;
    return {};
  });

  t.mock.method(LiveChatConversationModel, "create", async (data: AnyDoc) => {
    // Yield so two concurrent tabs really interleave between check and insert.
    await new Promise((resolve) => setImmediate(resolve));
    if (data.activeKey != null) {
      const duplicate = db.conversations.find(
        (doc) =>
          doc.tenantId.toString() === asId(data.tenantId) &&
          doc.customerId.toString() === asId(data.customerId) &&
          doc.activeKey === data.activeKey,
      );
      if (duplicate) {
        const error = new Error("duplicate key") as Error & { code: number };
        error.code = 11000;
        throw error;
      }
    }
    const now = new Date();
    const doc = conversationDoc({
      _id: nextId("8"),
      tenantId: objectId(asId(data.tenantId)),
      customerId: objectId(asId(data.customerId)),
      status: data.status ?? "WAITING",
      activeKey: data.activeKey ?? null,
      lastMessageAt: data.lastMessageAt ?? now,
      createdAt: now,
      updatedAt: now,
    });
    db.conversations.push(doc);
    return doc;
  });

  t.mock.method(LiveChatConversationModel, "findOne", async (filter: AnyDoc) =>
    db.conversations.find((doc) => matchesConversation(doc, filter)) ?? null,
  );

  t.mock.method(
    LiveChatConversationModel,
    "findOneAndUpdate",
    async (filter: AnyDoc, update: AnyDoc) => {
      db.beforeConversationUpdate?.(filter, update);
      const doc = db.conversations.find((item) => matchesConversation(item, filter));
      if (!doc) return null;
      Object.assign(doc, update.$set ?? {});
      doc.updatedAt = new Date();
      if (
        update.$set?.status === "WAITING" &&
        update.$set?.assignedAgentId === null &&
        db.afterRequeueUpdate
      ) {
        const hook = db.afterRequeueUpdate;
        db.afterRequeueUpdate = undefined;
        await hook();
      }
      return doc;
    },
  );

  t.mock.method(LiveChatConversationModel, "updateOne", async (filter: AnyDoc, update: AnyDoc) => {
    const doc = db.conversations.find((item) => matchesConversation(item, filter));
    if (doc) Object.assign(doc, update.$set ?? {});
    return { acknowledged: true };
  });

  t.mock.method(LiveChatConversationModel, "deleteOne", async (filter: AnyDoc) => {
    const index = db.conversations.findIndex((doc) => matchesConversation(doc, filter));
    if (index >= 0) db.conversations.splice(index, 1);
    return { deletedCount: index >= 0 ? 1 : 0 };
  });

  t.mock.method(LiveChatConversationModel, "find", (filter: AnyDoc) => {
    const items = db.conversations
      .filter((doc) => matchesConversation(doc, filter))
      .sort((a, b) => a.lastMessageAt.getTime() - b.lastMessageAt.getTime());
    const chain = {
      sort: (spec: AnyDoc) => {
        if (spec?.createdAt !== undefined) {
          items.sort(
            (a, b) =>
              (a.createdAt.getTime() - b.createdAt.getTime()) *
              (spec.createdAt === -1 ? -1 : 1),
          );
        }
        return chain;
      },
      limit: async (count: number) => items.slice(0, count),
      // Awaiting the query directly (used by requeue) resolves the items.
      then: (
        resolve: (value: AnyDoc[]) => unknown,
        reject?: (reason: unknown) => unknown,
      ) => {
        const isRequeueLookup =
          filter.status === "ASSIGNED" && filter.assignedAgentId !== undefined;
        const gate = isRequeueLookup ? db.requeueFindGate : undefined;
        if (gate) db.requeueFindGate = undefined;
        (gate ?? Promise.resolve()).then(() => items).then(resolve, reject);
      },
    };
    return chain as never;
  });

  t.mock.method(LiveChatMessageModel, "create", async (data: AnyDoc) => {
    if (db.failNextMessageCreate) {
      db.failNextMessageCreate = false;
      throw new Error("message write failed");
    }
    // Lets a test simulate an end racing with the in-flight insert.
    db.beforeMessageCreate?.(data);
    if (data.clientMessageId != null) {
      const duplicate = db.messages.find(
        (message) =>
          message.conversationId.toString() === asId(data.conversationId) &&
          message.clientMessageId === data.clientMessageId,
      );
      if (duplicate) {
        const error = new Error("duplicate key") as Error & { code: number };
        error.code = 11000;
        throw error;
      }
    }
    const doc = messageDoc({
      _id: nextId("9"),
      conversationId: objectId(asId(data.conversationId)),
      tenantId: objectId(asId(data.tenantId)),
      senderId: objectId(asId(data.senderId)),
      senderRole: data.senderRole,
      message: data.message,
      clientMessageId: data.clientMessageId ?? null,
      createdAt: new Date(),
    });
    db.messages.push(doc);
    return doc;
  });

  t.mock.method(LiveChatMessageModel, "findOne", async (filter: AnyDoc) =>
    db.messages.find((message) => {
      if (filter.conversationId !== undefined && message.conversationId.toString() !== asId(filter.conversationId)) {
        return false;
      }
      if (filter.clientMessageId !== undefined && message.clientMessageId !== filter.clientMessageId) {
        return false;
      }
      if (filter._id !== undefined && message._id.toString() !== asId(filter._id)) return false;
      return true;
    }) ?? null,
  );

  t.mock.method(LiveChatMessageModel, "deleteOne", async (filter: AnyDoc) => {
    const index = db.messages.findIndex((message) => {
      if (filter._id !== undefined && message._id.toString() !== asId(filter._id)) return false;
      if (filter.tenantId !== undefined && message.tenantId.toString() !== asId(filter.tenantId)) {
        return false;
      }
      return true;
    });
    if (index >= 0) db.messages.splice(index, 1);
    return { deletedCount: index >= 0 ? 1 : 0 };
  });

  t.mock.method(LiveChatMessageModel, "find", (filter: AnyDoc) => {
    if (db.failMessageFind) {
      db.failMessageFind = false;
      throw new Error("message read failed");
    }
    const items = db.messages.filter((message) => matchesMessage(message, filter));
    let sorted = [...items];
    const chain = {
      sort: (spec: AnyDoc) => {
        const direction = spec?.createdAt === -1 ? -1 : 1;
        sorted = [...items].sort(
          (a, b) => (a.createdAt.getTime() - b.createdAt.getTime()) * direction,
        );
        return chain;
      },
      skip: (count: number) => {
        sorted = sorted.slice(count);
        return chain;
      },
      limit: async (count: number) => sorted.slice(0, count),
      // Awaiting the query directly (restore transcript) resolves the items.
      then: (resolve: (value: AnyDoc[]) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(sorted).then(resolve, reject),
    };
    return chain as never;
  });

  t.mock.method(LiveChatMessageModel, "countDocuments", async (filter: AnyDoc) =>
    db.messages.filter((message) => matchesMessage(message, filter)).length,
  );

  t.mock.method(LiveChatMessageModel, "updateOne", async (filter: AnyDoc, update: AnyDoc) => {
    const message = db.messages.find((item) => matchesMessage(item, filter));
    if (!message) return { modifiedCount: 0 };
    if (update.$set) Object.assign(message, update.$set);
    if (update.$push?.reactions) message.reactions.push(update.$push.reactions);
    if (update.$pull?.reactions) {
      const pulled = update.$pull.reactions;
      message.reactions = message.reactions.filter(
        (reaction: AnyDoc) =>
          !(
            reaction.emoji === pulled.emoji &&
            reaction.userId.toString() === asId(pulled.userId)
          ),
      );
    }
    return { modifiedCount: 1 };
  });

  t.mock.method(LiveChatMessageModel, "updateMany", async (filter: AnyDoc, update: AnyDoc) => {
    let modifiedCount = 0;
    for (const message of db.messages) {
      if (!matchesMessage(message, filter)) continue;
      Object.assign(message, update.$set ?? {});
      modifiedCount += 1;
    }
    return { modifiedCount };
  });

  t.mock.method(LiveChatAttachmentModel, "find", async (filter: AnyDoc) => {
    const ids: unknown[] = filter?._id?.$in ?? [];
    return db.attachments.filter(
      (attachment) =>
        ids.some((id) => attachment._id.toString() === asId(id)) &&
        attachment.tenantId.toString() === asId(filter.tenantId) &&
        attachment.conversationId.toString() === asId(filter.conversationId) &&
        attachment.uploaderId.toString() === asId(filter.uploaderId),
    );
  });

  t.mock.method(LiveChatAttachmentModel, "create", async (data: AnyDoc) => {
    const doc = {
      _id: objectId(nextId("a")),
      ...data,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    db.attachments.push(doc);
    return doc;
  });

  t.mock.method(LiveChatAttachmentModel, "findOne", async (filter: AnyDoc) =>
    db.attachments.find(
      (attachment) =>
        attachment._id.toString() === asId(filter._id) &&
        attachment.tenantId.toString() === asId(filter.tenantId),
    ) ?? null,
  );

  return db;
};

const startRealtime = async (
  t: TestContext,
  options: NonNullable<Parameters<typeof registerLiveChatHandlers>[1]> = {},
) => {
  const httpServer = createServer();
  const io = createRealtimeServer(httpServer, "http://localhost:3000");
  registerSocketAuth(io, { jwtSecret: TEST_JWT_SECRET });
  registerSocketSubscriptions(io);
  // Long grace period by default so unrelated tests never fire a requeue.
  const disposeLiveChat = registerLiveChatHandlers(io, {
    requeueDelayMs: 600_000,
    ...options,
  });
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  const { port } = httpServer.address() as AddressInfo;

  t.after(async () => {
    disposeLiveChat();
    io.disconnectSockets(true);
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
    clearRealtimeServer();
  });

  return { io, url: "http://127.0.0.1:" + port };
};

const connectClient = (url: string, token: string): TestSocket =>
  ioClient(url, { transports: ["websocket"], reconnection: false, auth: { token } });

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
    const timer = setTimeout(
      () => reject(new Error("timeout waiting for " + String(event))),
      timeoutMs,
    );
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

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const socketToken = (userId: string, role: Role, tenant?: string) =>
  createSocketToken(
    role === "SUPER_ADMIN" || tenant === undefined ? { userId, role } : { userId, role, tenantId: tenant },
    TEST_JWT_SECRET,
  );

const connectAs = async (
  url: string,
  userId: string,
  role: Role,
  tenant?: string,
): Promise<TestSocket> => {
  const client = connectClient(url, await socketToken(userId, role, tenant));
  const result = await waitForConnectResult(client);
  assert.equal(result, "connected");
  return client;
};

const requestChat = (client: TestSocket, message?: string): Promise<LiveChatRequestResult> =>
  new Promise((resolve) =>
    client.emit("livechat:request", message === undefined ? {} : { message }, resolve),
  );

const acceptChat = (client: TestSocket, id: string): Promise<LiveChatAcceptResult> =>
  new Promise((resolve) => client.emit("livechat:accept", { conversationId: id }, resolve));

const sendChatMessage = (
  client: TestSocket,
  id: string,
  message: string,
  clientMessageId?: string,
): Promise<LiveChatMessageResult> =>
  new Promise((resolve) =>
    client.emit(
      "livechat:message",
      {
        conversationId: id,
        message,
        ...(clientMessageId === undefined ? {} : { clientMessageId }),
      },
      resolve,
    ),
  );

const endChat = (client: TestSocket, id: string): Promise<LiveChatEndResult> =>
  new Promise((resolve) => client.emit("livechat:end", { conversationId: id }, resolve));

const openChat = (client: TestSocket, id: string): Promise<LiveChatOpenResult> =>
  new Promise((resolve) => client.emit("livechat:open", { conversationId: id }, resolve));

const syncChats = (client: TestSocket): Promise<LiveChatSyncResult> =>
  new Promise((resolve) => client.emit("livechat:sync", resolve));

// --------------------------------------------------------------- Chat creation

test("a customer starts a live chat without creating a ticket", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  t.after(() => customer.close());

  const result = await requestChat(customer, "My order is late");
  assert.equal(result.ok, true);
  assert.equal(result.conversation?.status, "WAITING");
  assert.equal(result.conversation?.messages.length, 1);
  assert.equal(result.conversation?.messages[0]?.message, "My order is late");
  assert.equal(result.conversation?.messages[0]?.senderRole, "CUSTOMER");
  assert.equal(db.conversations.length, 1);
  assert.equal(db.messages.length, 1);
  assert.equal(db.ticketCreates, 0);
  assert.equal(db.commentCreates, 0);
});

test("an empty request resumes an active chat and never creates another", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  t.after(() => customer.close());

  const first = await requestChat(customer, "Need help");
  const second = await requestChat(customer);
  assert.equal(first.conversation?.id, second.conversation?.id);
  assert.equal(second.conversation?.messages.length, 1);
  assert.equal(db.conversations.length, 1);
});

// ------------------------------------------------------------ Agent fan-out

test("incoming chats reach eligible agents of the same tenant only", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  const secondAgent = await connectAs(url, agent2Id, "AGENT", tenantId);
  const otherTenantAgent = await connectAs(url, otherAgentId, "AGENT", otherTenantId);
  t.after(() => {
    customer.close();
    agent.close();
    secondAgent.close();
    otherTenantAgent.close();
  });

  const incoming = waitForEvent(agent, "livechat:incoming");
  const secondIncoming = waitForEvent(secondAgent, "livechat:incoming");
  const otherTenantSilence = expectNoEvent(otherTenantAgent, "livechat:incoming");
  const customerSilence = expectNoEvent(customer, "livechat:incoming");

  const result = await requestChat(customer, "Printer is broken");
  const payload = await incoming;
  const secondPayload = await secondIncoming;
  await Promise.all([otherTenantSilence, customerSilence]);

  assert.equal(result.ok, true);
  assert.equal(payload.conversation.id, result.conversation?.id);
  assert.equal(payload.conversation.customer.name, "Casey Customer");
  assert.equal(payload.customerEmail, "casey@example.com");
  assert.equal(payload.initialMessage, "Printer is broken");
  assert.equal(secondPayload.conversation.id, payload.conversation.id);
});

// ------------------------------------------------------------- Atomic accept

test("only one agent wins a simultaneous accept and everyone sees the winner", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const firstAgent = await connectAs(url, agentId, "AGENT", tenantId);
  const secondAgent = await connectAs(url, agent2Id, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    firstAgent.close();
    secondAgent.close();
  });

  const started = await requestChat(customer, "I need a human");
  const id = started.conversation?.id;
  assert.ok(id);

  const customerAssigned = waitForEvent(customer, "livechat:assigned");
  const firstAssigned = waitForEvent(firstAgent, "livechat:assigned");
  const secondAssigned = waitForEvent(secondAgent, "livechat:assigned");

  const [firstResult, secondResult] = await Promise.all([
    acceptChat(firstAgent, id!),
    acceptChat(secondAgent, id!),
  ]);

  const winners = [firstResult, secondResult].filter((result) => result.ok);
  const losers = [firstResult, secondResult].filter((result) => !result.ok);
  assert.equal(winners.length, 1);
  assert.equal(losers.length, 1);
  assert.equal(losers[0]?.error, "already_assigned");
  assert.ok(losers[0]?.assignedAgentName);

  const winnerName = winners[0]?.conversation?.assignedAgent?.name;
  assert.ok(winnerName);
  assert.equal((await customerAssigned).assignedAgentName, winnerName);
  assert.equal((await firstAssigned).assignedAgentName, winnerName);
  assert.equal((await secondAssigned).assignedAgentName, winnerName);
  assert.equal(losers[0]?.assignedAgentName, winnerName);
});

// ------------------------------------------------------------- Authorization

test("unauthorized agents and customers cannot accept, open or message", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const otherTenantAgent = await connectAs(url, otherAgentId, "AGENT", otherTenantId);
  const sameTenantAgent = await connectAs(url, agent2Id, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    otherTenantAgent.close();
    sameTenantAgent.close();
  });

  const started = await requestChat(customer, "Help");
  const id = started.conversation?.id;
  assert.ok(id);

  // A customer is not an agent.
  assert.equal((await acceptChat(customer, id!)).ok, false);
  // Another tenant cannot see or accept the conversation.
  assert.equal((await acceptChat(otherTenantAgent, id!)).error, "not_found");
  assert.equal((await openChat(otherTenantAgent, id!)).error, "not_found");
  // A same-tenant agent who is not assigned cannot message.
  assert.equal((await sendChatMessage(sameTenantAgent, id!, "let me in")).error, "forbidden");

  // An agent cannot start a customer chat.
  assert.equal((await requestChat(sameTenantAgent, "hello")).ok, false);
});

test("the assigned agent can access the chat and other agents still cannot", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const winner = await connectAs(url, agentId, "AGENT", tenantId);
  const loser = await connectAs(url, agent2Id, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    winner.close();
    loser.close();
  });

  const started = await requestChat(customer, "Help");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(winner, id!)).ok, true);

  const opened = await openChat(winner, id!);
  assert.equal(opened.ok, true);
  assert.equal(opened.conversation?.assignedAgent?.name, "Alex Agent");
  assert.equal((await openChat(loser, id!)).ok, false);
});

// ---------------------------------------------------------------- Messaging

test("the customer and the assigned agent exchange persisted messages", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    agent.close();
  });

  const started = await requestChat(customer, "First");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agent, id!)).ok, true);

  const customerSeesReply = waitForEvent(customer, "livechat:message:new");
  const agentSeesCustomer = waitForEvent(agent, "livechat:message:new");
  const fromCustomer = await sendChatMessage(customer, id!, "Second", "client-1");
  assert.equal(fromCustomer.ok, true);
  assert.equal((await customerSeesReply).message.message, "Second");
  assert.equal((await agentSeesCustomer).message.message, "Second");

  const customerSeesAgent = waitForEvent(customer, "livechat:message:new");
  const agentSeesAgent = waitForEvent(agent, "livechat:message:new");
  const fromAgent = await sendChatMessage(agent, id!, "Third from agent");
  assert.equal(fromAgent.ok, true);
  assert.equal(fromAgent.message?.senderRole, "AGENT");
  assert.equal((await customerSeesAgent).message.message, "Third from agent");
  assert.equal((await agentSeesAgent).message.message, "Third from agent");

  assert.equal(db.messages.length, 3);

  // The same client id is stored once and returns the original message.
  const retry = await sendChatMessage(customer, id!, "Second", "client-1");
  assert.equal(retry.ok, true);
  assert.equal(retry.message?.id, fromCustomer.message?.id);
  assert.equal(db.messages.length, 3);
});

// ------------------------------------------------------- Restore after refresh

test("messages are restored after a customer reconnect", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const first = await connectAs(url, customerId, "CUSTOMER", tenantId);

  const started = await requestChat(first, "Persist me");
  const id = started.conversation?.id;
  assert.ok(id);
  first.disconnect();
  await wait(50);

  const second = await connectAs(url, customerId, "CUSTOMER", tenantId);
  t.after(() => second.close());
  const restored = await requestChat(second);

  assert.equal(restored.conversation?.id, id);
  assert.equal(restored.conversation?.messages.length, 1);
  assert.equal(restored.conversation?.messages[0]?.message, "Persist me");
  assert.equal(db.conversations.length, 1);
});

test("an agent reconnects to the queue and reopens an assigned chat", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);

  const started = await requestChat(customer, "Assigned chat");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agent, id!)).ok, true);
  agent.disconnect();
  await wait(50);

  const reconnected = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    reconnected.close();
  });

  const synced = await syncChats(reconnected);
  assert.equal(synced.ok, true);
  assert.equal(synced.assigned?.length, 1);
  assert.equal(synced.assigned?.[0]?.id, id);

  const opened = await openChat(reconnected, id!);
  assert.equal(opened.ok, true);
  assert.equal(opened.conversation?.messages[0]?.message, "Assigned chat");
});

// --------------------------------------------------------------------- Ending

test("ending a conversation notifies both sides and blocks more messages", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    agent.close();
  });

  const started = await requestChat(customer, "End me");
  const id = started.conversation?.id;
  assert.ok(id);
  await acceptChat(agent, id!);

  const customerEnded = waitForEvent(customer, "livechat:ended");
  const agentEnded = waitForEvent(agent, "livechat:ended");
  const ended = await endChat(customer, id!);
  assert.equal(ended.ok, true);
  assert.equal((await customerEnded).endedByRole, "CUSTOMER");
  assert.equal((await agentEnded).endedByRole, "CUSTOMER");
  assert.equal(db.conversations[0]?.status, "ENDED");
  assert.ok(db.conversations[0]?.endedAt);

  assert.equal((await sendChatMessage(customer, id!, "still there?")).error, "ended");
  assert.equal((await sendChatMessage(agent, id!, "still there?")).error, "ended");
  assert.equal((await acceptChat(agent, id!)).error, "ended");
});

// --------------------------------------------------------- Presence lifecycle

test("agent availability follows connections and multiple tabs", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { io, url } = await startRealtime(t);
  const agentFirst = await connectAs(url, agentId, "AGENT", tenantId);
  const agentSecond = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => {
    agentFirst.close();
    agentSecond.close();
  });

  assert.equal((await io.in(tenantAgentsRoom(tenantId)).fetchSockets()).length, 2);
  assert.equal((await io.in(userRoom(agentId)).fetchSockets()).length, 2);

  agentFirst.disconnect();
  await wait(80);
  assert.equal((await io.in(tenantAgentsRoom(tenantId)).fetchSockets()).length, 1);

  agentSecond.disconnect();
  await wait(80);
  assert.equal((await io.in(tenantAgentsRoom(tenantId)).fetchSockets()).length, 0);
});

test("a non-agent never joins the agent availability room", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { io, url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  t.after(() => customer.close());

  assert.equal((await io.in(tenantAgentsRoom(tenantId)).fetchSockets()).length, 0);
  assert.equal((await io.in(userRoom(customerId)).fetchSockets()).length, 1);
});

// ------------------------------------------------------ Isolation from tickets

test("live-chat rooms stay separate from ticket rooms", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { io, url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  t.after(() => customer.close());

  const started = await requestChat(customer, "No ticket");
  const id = started.conversation?.id;
  assert.ok(id);

  assert.equal((await io.in(liveChatRoom(id!)).fetchSockets()).length, 1);
  assert.equal((await io.in("ticket:" + id + ":customers").fetchSockets()).length, 0);
});

// ------------------------------------------------ Agent disconnect recovery

test("disconnecting one agent tab keeps the conversation assigned", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t, { requeueDelayMs: 50 });
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const tabOne = await connectAs(url, agentId, "AGENT", tenantId);
  const tabTwo = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    tabOne.close();
    tabTwo.close();
  });

  const started = await requestChat(customer, "Keep me assigned");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(tabOne, id!)).ok, true);

  tabOne.disconnect();
  await wait(150);

  assert.equal(db.conversations[0]?.status, "ASSIGNED");
  assert.equal(db.conversations[0]?.assignedAgentId?.toString(), agentId);
});

test("the last agent tab disconnecting requeues the chat", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t, { requeueDelayMs: 50 });
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  const otherAgent = await connectAs(url, agent2Id, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    agent.close();
    otherAgent.close();
  });

  const started = await requestChat(customer, "Requeue me");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agent, id!)).ok, true);

  const customerRequeued = waitForEvent(customer, "livechat:requeued");
  const agentIncoming = waitForEvent(otherAgent, "livechat:incoming");
  agent.disconnect();

  assert.equal((await customerRequeued).conversationId, id);
  assert.equal((await agentIncoming).conversation.id, id);
  assert.equal(db.conversations[0]?.status, "WAITING");
  assert.equal(db.conversations[0]?.assignedAgentId, null);
});

test("reconnecting inside the grace period cancels the requeue", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t, { requeueDelayMs: 150 });
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => customer.close());

  const started = await requestChat(customer, "Stay assigned");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agent, id!)).ok, true);

  agent.disconnect();
  const reconnected = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => reconnected.close());
  await wait(300);

  assert.equal(db.conversations[0]?.status, "ASSIGNED");
  assert.equal(db.conversations[0]?.assignedAgentId?.toString(), agentId);
});

test("an agent cannot send after the chat was requeued", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { url } = await startRealtime(t, { requeueDelayMs: 50 });
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => customer.close());

  const started = await requestChat(customer, "Old agent");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agent, id!)).ok, true);

  agent.disconnect();
  await wait(150);

  const reconnected = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => reconnected.close());
  const result = await sendChatMessage(reconnected, id!, "still here?");
  assert.equal(result.ok, false);
  assert.equal(result.error, "forbidden");
});

// -------------------------------------------- Concurrent active conversations

test("two tabs requesting at once share one active conversation", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const tabOne = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const tabTwo = await connectAs(url, customerId, "CUSTOMER", tenantId);
  t.after(() => {
    tabOne.close();
    tabTwo.close();
  });

  const [first, second] = await Promise.all([
    requestChat(tabOne, "From tab one"),
    requestChat(tabTwo, "From tab two"),
  ]);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(first.conversation?.id, second.conversation?.id);
  assert.equal(db.conversations.length, 1);
  assert.equal(db.messages.length, 1);

  // Ending releases the active guard, so a new chat can start.
  assert.equal((await endChat(tabOne, first.conversation!.id)).ok, true);
  const next = await requestChat(tabOne, "A new chat");
  assert.equal(next.ok, true);
  assert.notEqual(next.conversation?.id, first.conversation?.id);
  assert.equal(db.conversations.length, 2);
});

// ------------------------------------------------- Creation and accept safety

test("a failed initial message leaves no empty waiting chat", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  t.after(() => customer.close());

  db.failNextMessageCreate = true;
  const result = await requestChat(customer, "This write fails");
  assert.equal(result.ok, false);
  assert.equal(db.conversations.length, 0);
});

test("a won accept is reported even if the transcript cannot load", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    agent.close();
  });

  const started = await requestChat(customer, "Accept me");
  const id = started.conversation?.id;
  assert.ok(id);

  const assignedEvent = waitForEvent(customer, "livechat:assigned");
  db.failMessageFind = true;
  const accepted = await acceptChat(agent, id!);
  assert.equal(accepted.ok, true);
  assert.ok(accepted.assignedAgentName);
  assert.equal((await assignedEvent).conversationId, id);
});

// ---------------------------------------------------------- Message/end race

test("a message racing with the end of the chat is discarded", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    agent.close();
  });

  const started = await requestChat(customer, "Race");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agent, id!)).ok, true);

  const silence = expectNoEvent(customer, "livechat:message:new");
  db.beforeMessageCreate = () => {
    const conversation = db.conversations[0];
    if (conversation) {
      conversation.status = "ENDED";
      conversation.activeKey = null;
      conversation.endedAt = new Date();
    }
  };
  const result = await sendChatMessage(agent, id!, "too late");
  db.beforeMessageCreate = undefined;

  assert.equal(result.ok, false);
  assert.equal(result.error, "ended");
  assert.equal(db.messages.filter((message) => message.message === "too late").length, 0);
  await silence;
});

// -------------------------------------------------------------- Rate limiting

test("token buckets refill over time", async () => {
  const { TokenBucket } = await import("../src/realtime/rate-limit.js");
  let now = 0;
  const bucket = new TokenBucket({ capacity: 2, refillPerSecond: 1 }, () => now);

  assert.equal(bucket.take().ok, true);
  assert.equal(bucket.take().ok, true);
  const denied = bucket.take();
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.ok(denied.retryAfterMs > 0);

  now = 1000;
  assert.equal(bucket.take().ok, true);
});

test("live-chat events are rate limited per socket and recover", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { url } = await startRealtime(t, {
    rateLimit: {
      perSocket: { capacity: 2, refillPerSecond: 10 },
      perUser: { capacity: 100, refillPerSecond: 100 },
      costs: {},
    },
  });
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  t.after(() => customer.close());

  assert.equal((await requestChat(customer)).ok, true);
  assert.equal((await requestChat(customer)).ok, true);
  const denied = await requestChat(customer);
  assert.equal(denied.ok, false);
  assert.equal(denied.error, "rate_limited");
  assert.ok((denied.retryAfterMs ?? 0) > 0);

  await wait(150);
  assert.equal((await requestChat(customer)).ok, true);
});

test("the per-user limit is shared by an agent's tabs but not other users", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { url } = await startRealtime(t, {
    rateLimit: {
      perSocket: { capacity: 100, refillPerSecond: 100 },
      // Slow refill keeps the shared-bucket assertion deterministic.
      perUser: { capacity: 2, refillPerSecond: 0.001 },
      costs: {},
    },
  });
  const tabOne = await connectAs(url, agentId, "AGENT", tenantId);
  const tabTwo = await connectAs(url, agentId, "AGENT", tenantId);
  const otherAgent = await connectAs(url, agent2Id, "AGENT", tenantId);
  t.after(() => {
    tabOne.close();
    tabTwo.close();
    otherAgent.close();
  });

  assert.equal((await syncChats(tabOne)).ok, true);
  assert.equal((await syncChats(tabTwo)).ok, true);
  const denied = await syncChats(tabOne);
  assert.equal(denied.ok, false);
  assert.equal(denied.error, "rate_limited");

  // A different authenticated user has a separate bucket.
  assert.equal((await syncChats(otherAgent)).ok, true);
});

test("live-chat rate limits do not affect ticket events", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { url } = await startRealtime(t, {
    rateLimit: {
      perSocket: { capacity: 1, refillPerSecond: 1 },
      perUser: { capacity: 1, refillPerSecond: 1 },
      costs: {},
    },
  });
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  t.after(() => customer.close());

  assert.equal((await requestChat(customer)).ok, true);
  assert.equal((await requestChat(customer)).error, "rate_limited");

  const ticketId = "64b7f0c2a1b3c4d5e6f78999";
  t.mock.method(TicketModel, "findOne", async () => ({
    _id: objectId(ticketId),
    tenantId: objectId(tenantId),
    customerId: objectId(customerId),
    assignedAgentId: null,
    status: "OPEN",
    priority: "NORMAL",
  }));
  const subscribed = await new Promise<{ ok: boolean }>((resolve) =>
    customer.emit("ticket:subscribe", { ticketId }, resolve),
  );
  assert.equal(subscribed.ok, true);
});

// ------------------------------------------------ Receipts, typing, presence

const markDelivered = (client: TestSocket, id: string, messageIds: string[]) =>
  new Promise<{ ok: boolean; error?: string }>((resolve) =>
    client.emit("livechat:delivered", { conversationId: id, messageIds }, resolve),
  );

const markRead = (client: TestSocket, id: string, messageIds: string[]) =>
  new Promise<{ ok: boolean; error?: string }>((resolve) =>
    client.emit("livechat:read", { conversationId: id, messageIds }, resolve),
  );

const sendTyping = (client: TestSocket, id: string, isTyping: boolean): void => {
  client.emit("livechat:typing", { conversationId: id, isTyping });
};

const reactChat = (client: TestSocket, messageId: string, emoji: string) =>
  new Promise<{ ok: boolean; error?: string; reactions?: Array<{ emoji: string; count: number }> }>(
    (resolve) =>
      client.emit("livechat:reaction", { messageId, emoji: emoji as never }, resolve),
  );

const searchChat = (
  client: TestSocket,
  id: string,
  query: string,
  page?: number,
  limit?: number,
) =>
  new Promise<{
    ok: boolean;
    error?: string;
    total?: number;
    items?: Array<{ messageId: string; message: string }>;
    page?: number;
    limit?: number;
  }>((resolve) =>
    client.emit(
      "livechat:search",
      {
        conversationId: id,
        query,
        ...(page === undefined ? {} : { page }),
        ...(limit === undefined ? {} : { limit }),
      },
      resolve,
    ),
  );

const setupAssignedChat = async (t: TestContext, options: Record<string, unknown> = {}) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t, options);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    agent.close();
  });
  const started = await requestChat(customer, "Hello");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agent, id!)).ok, true);
  return { db, url, customer, agent, id: id! };
};

test("delivered and read receipts update the sender's message", async (t) => {
  const { db, customer, agent, id } = await setupAssignedChat(t);
  const sent = await sendChatMessage(customer, id, "Receipt me");
  const messageId = sent.message?.id;
  assert.ok(messageId);

  const deliveredEvent = waitForEvent(customer, "livechat:receipt");
  assert.equal((await markDelivered(agent, id, [messageId!])).ok, true);
  const delivered = await deliveredEvent;
  assert.equal(delivered.status, "DELIVERED");
  assert.deepEqual(delivered.messageIds, [messageId]);

  const readEvent = waitForEvent(customer, "livechat:receipt");
  assert.equal((await markRead(agent, id, [messageId!])).ok, true);
  assert.equal((await readEvent).status, "READ");

  const stored = db.messages.find((message) => message._id.toString() === messageId);
  assert.ok(stored?.deliveredAt);
  assert.ok(stored?.readAt);

  // Restored transcript carries the persisted receipts.
  const reopened = await openChat(customer, id);
  const restored = reopened.conversation?.messages.find((item) => item.id === messageId);
  assert.ok(restored?.deliveredAt);
  assert.ok(restored?.readAt);
});

test("a non-participant cannot mark messages delivered or read", async (t) => {
  const { url, id } = await setupAssignedChat(t);
  const outsider = await connectAs(url, agent2Id, "AGENT", tenantId);
  const otherTenant = await connectAs(url, otherAgentId, "AGENT", otherTenantId);
  t.after(() => {
    outsider.close();
    otherTenant.close();
  });

  const sent = await sendChatMessage(
    (await connectAs(url, customerId, "CUSTOMER", tenantId)),
    id,
    "Private",
  );
  const messageId = sent.message?.id;
  assert.ok(messageId);

  assert.equal((await markDelivered(outsider, id, [messageId!])).error, "forbidden");
  assert.equal((await markRead(otherTenant, id, [messageId!])).error, "not_found");
});

test("typing is authorized, auto-expires and is cleaned up on disconnect", async (t) => {
  const { url, customer, agent, id } = await setupAssignedChat(t, { typingTimeoutMs: 60 });
  const otherTenant = await connectAs(url, otherAgentId, "AGENT", otherTenantId);
  t.after(() => otherTenant.close());

  const events: Array<{ userId: string; isTyping: boolean }> = [];
  agent.on("livechat:typing:update", (payload) => events.push(payload));

  sendTyping(customer, id, true);
  await wait(130);
  assert.deepEqual(events.map((event) => event.isTyping), [true, false]);

  events.length = 0;
  sendTyping(otherTenant, id, true);
  await wait(130);
  assert.equal(events.length, 0);

  events.length = 0;
  sendTyping(customer, id, true);
  await wait(10);
  customer.disconnect();
  await wait(100);
  assert.equal(events.some((event) => event.isTyping === false), true);
});

test("presence follows the last tab and includes last-seen offline", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agentTabOne = await connectAs(url, agentId, "AGENT", tenantId);
  const agentTabTwo = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    agentTabOne.close();
    agentTabTwo.close();
  });

  const started = await requestChat(customer, "Presence");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agentTabOne, id!)).ok, true);

  const events: Array<{ userId: string; online: boolean; lastSeenAt?: string }> = [];
  customer.on("livechat:presence", (payload) => events.push(payload));
  await openChat(customer, id!);
  assert.equal(
    events.some((event) => event.userId === agentId && event.online),
    true,
  );

  events.length = 0;
  agentTabOne.disconnect();
  await wait(150);
  assert.equal(events.some((event) => event.userId === agentId && !event.online), false);

  agentTabTwo.disconnect();
  await wait(250);
  const offline = events.find((event) => event.userId === agentId && !event.online);
  assert.ok(offline);
  assert.ok(offline.lastSeenAt);
});

// -------------------------------------------------------------- Reactions

test("reactions toggle, deduplicate and stay authorized", async (t) => {
  const { customer, agent, id } = await setupAssignedChat(t);
  const sent = await sendChatMessage(customer, id, "React to this");
  const messageId = sent.message?.id;
  assert.ok(messageId);

  const update = waitForEvent(agent, "livechat:reaction:update");
  const added = await reactChat(agent, messageId!, "👍");
  assert.equal(added.ok, true);
  const payload = await update;
  assert.equal(payload.messageId, messageId);
  assert.equal(payload.reactions[0]?.count, 1);

  // Same user and emoji toggles off instead of storing a duplicate.
  const toggled = await reactChat(agent, messageId!, "👍");
  assert.equal(toggled.ok, true);
  assert.equal(toggled.reactions?.length ?? 0, 0);

  const invalid = await reactChat(agent, messageId!, "🔥");
  assert.equal(invalid.ok, false);

  const outsider = await reactChat(
    (await connectAs((await startRealtime(t)).url, agent2Id, "AGENT", tenantId)),
    messageId!,
    "👍",
  );
  assert.equal(outsider.ok, false);
});

// ----------------------------------------------------------------- Search

test("search is scoped to the authorized conversation and paginates", async (t) => {
  const { url, customer, id } = await setupAssignedChat(t);
  await sendChatMessage(customer, id, "needle one");
  await sendChatMessage(customer, id, "needle two");
  await sendChatMessage(customer, id, "unrelated");

  const first = await searchChat(customer, id, "needle", 1, 1);
  assert.equal(first.ok, true);
  assert.equal(first.total, 2);
  assert.equal(first.items?.length, 1);
  assert.equal(first.page, 1);

  const second = await searchChat(customer, id, "needle", 2, 1);
  assert.equal(second.items?.length, 1);
  assert.notEqual(second.items?.[0]?.messageId, first.items?.[0]?.messageId);

  const empty = await searchChat(customer, id, "nothing-matches");
  assert.equal(empty.ok, true);
  assert.equal(empty.total, 0);
  assert.deepEqual(empty.items, []);

  const outsider = await connectAs(url, agent2Id, "AGENT", tenantId);
  t.after(() => outsider.close());
  assert.equal((await searchChat(outsider, id, "hello")).ok, false);
});

// ------------------------------------------------------------ Attachments

test("attachments validate bytes, store safely and authorize downloads", async (t) => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const os = await import("node:os");
  const path = await import("node:path");
  const { LocalLiveChatStorage, DisabledLiveChatStorage } = await import(
    "../src/storage/livechat-storage.js"
  );
  const { uploadLiveChatAttachment, downloadLiveChatAttachment } = await import(
    "../src/services/livechat-attachment.service.js"
  );
  const { detectAttachment, maxAttachmentBytes } = await import(
    "../src/lib/livechat-attachment.js"
  );

  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from("live-chat-test"),
  ]);
  assert.equal(detectAttachment(png, "photo.png")?.mimeType, "image/png");
  assert.equal(detectAttachment(Buffer.from("plain text"), "fake.png"), null);
  assert.equal(detectAttachment(Buffer.from("hello"), "note.txt")?.mimeType, "text/plain");

  mockUsers(t);
  const db = mockLiveChatDb(t);
  db.conversations.push(conversationDoc());

  const directory = await mkdtemp(path.join(os.tmpdir(), "livechat-attachments-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const storage = new LocalLiveChatStorage(directory);

  const customer = { userId: customerId, role: "CUSTOMER", tenantId } as never;
  const otherCustomer = { userId: otherCustomerId, role: "CUSTOMER", tenantId } as never;
  const otherTenantAgent = {
    userId: otherAgentId,
    role: "AGENT",
    tenantId: otherTenantId,
  } as never;

  const uploaded = await uploadLiveChatAttachment(
    customer,
    conversationId,
    { name: "photo.png", data: png },
    storage,
  );
  assert.equal(uploaded.ok, true);
  const attachmentId = uploaded.attachment?.id;
  assert.ok(attachmentId);
  assert.equal(db.attachments.length, 1);

  const downloaded = await downloadLiveChatAttachment(customer, attachmentId!, storage);
  assert.equal(downloaded.ok, true);
  assert.deepEqual(downloaded.data, png);

  const denied = await downloadLiveChatAttachment(otherCustomer, attachmentId!, storage);
  assert.equal(denied.ok, false);
  const crossTenant = await downloadLiveChatAttachment(
    otherTenantAgent,
    attachmentId!,
    storage,
  );
  assert.equal(crossTenant.error, "not_found");

  const unavailable = await uploadLiveChatAttachment(
    customer,
    conversationId,
    { name: "photo.png", data: png },
    new DisabledLiveChatStorage(),
  );
  assert.equal(unavailable.error, "storage_unavailable");

  const invalidType = await uploadLiveChatAttachment(
    customer,
    conversationId,
    { name: "fake.png", data: Buffer.from("not an image") },
    storage,
  );
  assert.equal(invalidType.error, "unsupported_file_type");

  const tooLarge = Buffer.concat([
    png,
    Buffer.alloc(maxAttachmentBytes() + 1 - png.length, 1),
  ]);
  const oversized = await uploadLiveChatAttachment(
    customer,
    conversationId,
    { name: "big.png", data: tooLarge },
    storage,
  );
  assert.equal(oversized.error, "file_too_large");

  await assert.rejects(() => storage.get("../outside.png"));
});

// -------------------------------------------------- Close and start a new chat

test("an agent closes a chat and the customer immediately starts a new one", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    agent.close();
  });

  const started = await requestChat(customer, "Old chat");
  const oldId = started.conversation?.id;
  assert.ok(oldId);
  assert.equal((await acceptChat(agent, oldId!)).ok, true);

  const customerEnded = waitForEvent(customer, "livechat:ended");
  assert.equal((await endChat(agent, oldId!)).ok, true);
  assert.equal((await customerEnded).conversationId, oldId);
  assert.equal(db.conversations[0]?.status, "ENDED");
  assert.equal(db.conversations[0]?.activeKey, null);

  // A closed conversation accepts no more messages.
  assert.equal((await sendChatMessage(customer, oldId!, "late")).error, "ended");

  // The next request is a brand-new conversation, not a reopened one.
  const fresh = await requestChat(customer, "New chat");
  const newId = fresh.conversation?.id;
  assert.ok(newId);
  assert.notEqual(newId, oldId);
  assert.equal(db.conversations.length, 2);
  assert.equal(
    db.conversations.filter((conversation) => conversation.activeKey === "ACTIVE").length,
    1,
  );

  // The old conversation and its messages remain in storage.
  const old = db.conversations.find((conversation) => conversation._id.toString() === oldId);
  assert.equal(old?.status, "ENDED");
  assert.ok(
    db.messages.some((message) => message.conversationId.toString() === oldId),
  );
});

test("a non-assigned agent cannot close a conversation", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  const outsider = await connectAs(url, agent2Id, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    agent.close();
    outsider.close();
  });

  const started = await requestChat(customer, "Mine");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agent, id!)).ok, true);

  assert.equal((await endChat(outsider, id!)).error, "forbidden");
  assert.equal(db.conversations[0]?.status, "ASSIGNED");
});

test("a tenant admin can close a chat and the agent sees it in history", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  const admin = await connectAs(url, adminId, "ADMIN", tenantId);
  t.after(() => {
    customer.close();
    agent.close();
    admin.close();
  });

  const started = await requestChat(customer, "Admin closes this");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agent, id!)).ok, true);

  assert.equal((await endChat(admin, id!)).ok, true);
  assert.equal(db.conversations[0]?.status, "ENDED");

  const synced = await syncChats(agent);
  assert.equal(synced.ok, true);
  assert.equal(synced.history?.some((conversation) => conversation.id === id), true);
});

test("concurrent new-chat requests after a close create one active chat", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  t.after(() => customer.close());

  const first = await requestChat(customer, "First");
  const firstId = first.conversation?.id;
  assert.ok(firstId);
  assert.equal((await endChat(customer, firstId!)).ok, true);

  const [a, b] = await Promise.all([
    requestChat(customer, "Again A"),
    requestChat(customer, "Again B"),
  ]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(a.conversation?.id, b.conversation?.id);
  assert.equal(
    db.conversations.filter((conversation) => conversation.activeKey === "ACTIVE").length,
    1,
  );
});

test("a customer refresh restores the latest ended chat and can start over", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  const otherCustomer = await connectAs(url, otherCustomerId, "CUSTOMER", tenantId);
  t.after(() => {
    customer.close();
    agent.close();
    otherCustomer.close();
  });

  const started = await requestChat(customer, "Before refresh");
  const oldId = started.conversation?.id;
  assert.ok(oldId);
  assert.equal((await acceptChat(agent, oldId!)).ok, true);
  assert.equal((await endChat(agent, oldId!)).ok, true);

  // A refresh is a new empty request on the same authenticated customer.
  const restored = await requestChat(customer);
  assert.equal(restored.ok, true);
  assert.equal(restored.conversation?.id, oldId);
  assert.equal(restored.conversation?.status, "ENDED");
  assert.ok((restored.conversation?.messages.length ?? 0) > 0);

  // Another customer never sees this conversation.
  const other = await requestChat(otherCustomer);
  assert.notEqual(other.conversation?.id, oldId);

  // Starting over creates a new id and leaves the old chat intact.
  const fresh = await requestChat(customer, "After refresh");
  const newId = fresh.conversation?.id;
  assert.ok(newId);
  assert.notEqual(newId, oldId);
  const old = db.conversations.find(
    (conversation) => conversation._id.toString() === oldId,
  );
  assert.equal(old?.status, "ENDED");
  assert.ok(db.messages.some((message) => message.conversationId.toString() === oldId));
});

// ------------------------------------------------------ Hardening regressions

test("a message cannot broadcast when the chat ends during sender loading", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    agent.close();
  });

  const started = await requestChat(customer, "Sender lookup race");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agent, id!)).ok, true);

  const silence = expectNoEvent(customer, "livechat:message:new");
  let fired = false;
  userFindHook = (foundId) => {
    if (fired || foundId !== agentId) return;
    fired = true;
    const conversation = db.conversations[0];
    if (conversation) {
      conversation.status = "ENDED";
      conversation.activeKey = null;
      conversation.endedAt = new Date();
    }
  };
  const result = await sendChatMessage(agent, id!, "Too late to broadcast");
  userFindHook = undefined;

  assert.equal(result.ok, false);
  assert.equal(result.error, "ended");
  assert.equal(
    db.messages.filter((message) => message.message === "Too late to broadcast").length,
    0,
  );
  await silence;
});

test("the old agent cannot end a chat reassigned during the end operation", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    agent.close();
  });

  const started = await requestChat(customer, "Reassign me");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agent, id!)).ok, true);

  db.beforeConversationUpdate = (filter) => {
    if ((filter.status as AnyDoc | undefined)?.$ne === "ENDED") {
      const conversation = db.conversations[0];
      if (conversation) conversation.assignedAgentId = objectId(agent2Id);
    }
  };
  const result = await endChat(agent, id!);
  db.beforeConversationUpdate = undefined;

  assert.equal(result.ok, false);
  assert.equal(result.error, "forbidden");
  assert.equal(db.conversations[0]?.status, "ASSIGNED");
  assert.equal(db.conversations[0]?.assignedAgentId?.toString(), agent2Id);
});

test("a reconnect during in-flight requeue work prevents the requeue", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t, { requeueDelayMs: 50 });
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  const otherAgent = await connectAs(url, agent2Id, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    otherAgent.close();
  });

  const started = await requestChat(customer, "Hold the requeue");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agent, id!)).ok, true);

  let release!: () => void;
  db.requeueFindGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const silence = expectNoEvent(otherAgent, "livechat:incoming");
  agent.disconnect();
  await wait(120);

  const reconnected = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => reconnected.close());
  release();
  await wait(220);

  assert.equal(db.conversations[0]?.status, "ASSIGNED");
  assert.equal(db.conversations[0]?.assignedAgentId?.toString(), agentId);
  await silence;
});

test("requeued agents get a summary and latest message, not the transcript", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { url } = await startRealtime(t, { requeueDelayMs: 50 });
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  const otherAgent = await connectAs(url, agent2Id, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    agent.close();
    otherAgent.close();
  });

  const started = await requestChat(customer, "First customer message");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agent, id!)).ok, true);
  assert.equal((await sendChatMessage(agent, id!, "Agent reply")).ok, true);

  const incoming = waitForEvent(otherAgent, "livechat:incoming");
  agent.disconnect();
  const payload = await incoming;

  assert.equal(payload.initialMessage, "Agent reply");
  assert.equal(payload.conversation.lastMessage?.message, "Agent reply");
  assert.equal((payload.conversation as AnyDoc).messages, undefined);
  assert.equal(JSON.stringify(payload).includes("First customer message"), false);
});

// -------------------------------------------------- Deployment index safety

test("active-index planning keeps one chat per customer and ends duplicates", () => {
  const docs = [
    {
      _id: objectId("64b7f0c2a1b3c4d5e6f70001"),
      tenantId: objectId(tenantId),
      customerId: objectId(customerId),
      status: "WAITING",
      lastMessageAt: new Date("2026-01-01T00:00:00Z"),
      activeKey: "ACTIVE",
    },
    {
      _id: objectId("64b7f0c2a1b3c4d5e6f70002"),
      tenantId: objectId(tenantId),
      customerId: objectId(customerId),
      status: "ASSIGNED",
      assignedAgentId: objectId(agentId),
      lastMessageAt: new Date("2026-01-02T00:00:00Z"),
      activeKey: "ACTIVE",
    },
    {
      _id: objectId("64b7f0c2a1b3c4d5e6f70003"),
      tenantId: objectId(tenantId),
      customerId: objectId(customerId),
      status: "WAITING",
      lastMessageAt: new Date("2026-01-03T00:00:00Z"),
      activeKey: null,
    },
    {
      _id: objectId("64b7f0c2a1b3c4d5e6f70004"),
      tenantId: objectId(tenantId),
      customerId: objectId(otherCustomerId),
      status: "ENDED",
      lastMessageAt: new Date("2026-01-04T00:00:00Z"),
    },
  ];

  const plan = planActiveKeyBackfill(docs);
  assert.equal(plan.groups, 1);
  assert.deepEqual(plan.canonical, ["64b7f0c2a1b3c4d5e6f70002"]);
  assert.deepEqual([...plan.duplicates].sort(), [
    "64b7f0c2a1b3c4d5e6f70001",
    "64b7f0c2a1b3c4d5e6f70003",
  ]);
  assert.deepEqual(plan.needsActiveKey, []);
});

test("active-index verification rejects a missing or malformed index", () => {
  const valid = [
    {
      name: "livechat_active_conversation_unique",
      key: { tenantId: 1, customerId: 1, activeKey: 1 },
      unique: true,
      partialFilterExpression: { activeKey: "ACTIVE" },
    },
  ];
  assert.equal(validateActiveIndex(valid).ok, true);

  const missing = validateActiveIndex([]);
  assert.equal(missing.ok, false);
  assert.match(missing.error ?? "", /migrat/i);

  assert.equal(validateActiveIndex([{ ...valid[0], unique: false }]).ok, false);
  assert.equal(
    validateActiveIndex([{ ...valid[0], partialFilterExpression: {} }]).ok,
    false,
  );
});

test("live chat answers unavailable until the deployment index is verified", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { url } = await startRealtime(t, { isAvailable: () => false });
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  t.after(() => customer.close());

  const result = await requestChat(customer, "Index not ready");
  assert.equal(result.ok, false);
  assert.equal(result.error, "unavailable");
});

// --------------------------------------------------- Final hardening checks

test("live-chat availability initializes indexes before verifying them", async () => {
  const { prepareLiveChatAvailability } = await import(
    "../src/realtime/livechat-availability.js"
  );
  const order: string[] = [];
  const ready = await prepareLiveChatAvailability({
    initIndex: async () => {
      order.push("init");
    },
    verifyIndex: async () => {
      order.push("verify");
      return { ok: true };
    },
    onReady: () => order.push("ready"),
    onError: (message) => order.push("error:" + message),
  });

  assert.equal(ready, true);
  assert.deepEqual(order, ["init", "verify", "ready"]);
});

test("an index initialization failure disables live chat without throwing", async () => {
  const { prepareLiveChatAvailability } = await import(
    "../src/realtime/livechat-availability.js"
  );
  let verified = false;
  const errors: string[] = [];
  const ready = await prepareLiveChatAvailability({
    initIndex: async () => {
      throw new Error("duplicate key");
    },
    verifyIndex: async () => {
      verified = true;
      return { ok: true };
    },
    onError: (message) => errors.push(message),
  });

  assert.equal(ready, false);
  assert.equal(verified, false);
  assert.match(errors[0] ?? "", /duplicate key/);
});

test("active-index planning reports stale ended rows and sorts missing activity safely", () => {
  const plan = planActiveKeyBackfill([
    {
      _id: objectId("64b7f0c2a1b3c4d5e6f70010"),
      tenantId: objectId(tenantId),
      customerId: objectId(customerId),
      status: "ENDED",
      activeKey: "ACTIVE",
      lastMessageAt: new Date("2026-01-01T00:00:00Z"),
    },
    {
      _id: objectId("64b7f0c2a1b3c4d5e6f70011"),
      tenantId: objectId(tenantId),
      customerId: objectId(otherCustomerId),
      status: "WAITING",
      activeKey: null,
    },
    {
      _id: objectId("64b7f0c2a1b3c4d5e6f70012"),
      tenantId: objectId(tenantId),
      customerId: objectId(otherCustomerId),
      status: "WAITING",
      activeKey: null,
      lastMessageAt: new Date("2026-01-02T00:00:00Z"),
    },
  ]);

  assert.deepEqual(plan.staleEnded, ["64b7f0c2a1b3c4d5e6f70010"]);
  assert.equal(plan.groups, 1);
  assert.deepEqual(plan.canonical, ["64b7f0c2a1b3c4d5e6f70012"]);
  assert.deepEqual(plan.duplicates, ["64b7f0c2a1b3c4d5e6f70011"]);
});

test("a reconnect during a multi-chat requeue restores the whole batch", async (t) => {
  mockUsers(t);
  const db = mockLiveChatDb(t);
  const { url } = await startRealtime(t, { requeueDelayMs: 50 });
  const customerOne = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const customerTwo = await connectAs(url, otherCustomerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => {
    customerOne.close();
    customerTwo.close();
  });

  const first = await requestChat(customerOne, "First chat");
  const second = await requestChat(customerTwo, "Second chat");
  const firstId = first.conversation?.id;
  const secondId = second.conversation?.id;
  assert.ok(firstId);
  assert.ok(secondId);
  assert.equal((await acceptChat(agent, firstId!)).ok, true);
  assert.equal((await acceptChat(agent, secondId!)).ok, true);

  const originalAcceptedAt = db.conversations.map((conversation) => conversation.acceptedAt);
  assert.ok(originalAcceptedAt.every((value) => value instanceof Date));

  let reconnected: TestSocket | null = null;
  db.afterRequeueUpdate = async () => {
    reconnected = await connectAs(url, agentId, "AGENT", tenantId);
  };

  agent.disconnect();
  await wait(250);
  t.after(() => reconnected?.close());

  assert.ok(reconnected);
  assert.equal(
    db.conversations.every((conversation) => conversation.status === "ASSIGNED"),
    true,
  );
  assert.equal(
    db.conversations.every(
      (conversation) => conversation.assignedAgentId?.toString() === agentId,
    ),
    true,
  );
  assert.deepEqual(
    db.conversations.map((conversation) => conversation.acceptedAt),
    originalAcceptedAt,
  );
});

test("reconnecting does not reset the per-user rate limit", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { url } = await startRealtime(t, {
    rateLimit: {
      perSocket: { capacity: 100, refillPerSecond: 0.001 },
      perUser: { capacity: 2, refillPerSecond: 0.001 },
      costs: {},
    },
  });
  const tabOne = await connectAs(url, agentId, "AGENT", tenantId);
  assert.equal((await syncChats(tabOne)).ok, true);
  assert.equal((await syncChats(tabOne)).ok, true);
  assert.equal((await syncChats(tabOne)).error, "rate_limited");

  tabOne.disconnect();
  const tabTwo = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => tabTwo.close());
  assert.equal((await syncChats(tabTwo)).error, "rate_limited");
});

test("a user-level rejection does not consume the socket token", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { url } = await startRealtime(t, {
    rateLimit: {
      perSocket: { capacity: 2, refillPerSecond: 0 },
      perUser: { capacity: 1, refillPerSecond: 100 },
      costs: {},
    },
  });
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => agent.close());

  assert.equal((await syncChats(agent)).ok, true);
  assert.equal((await syncChats(agent)).error, "rate_limited");

  await wait(60);
  assert.equal((await syncChats(agent)).ok, true);
});

test("per-user rate buckets stay bounded and expire when idle", async () => {
  const { LiveChatRateLimiter } = await import("../src/realtime/rate-limit.js");
  let now = 0;
  const limiter = new LiveChatRateLimiter(
    {
      perSocket: { capacity: 5, refillPerSecond: 1 },
      perUser: { capacity: 5, refillPerSecond: 1 },
      costs: {},
    },
    () => now,
    { maxUserBuckets: 2, userBucketTtlMs: 1000 },
  );

  for (let index = 0; index < 5; index += 1) {
    limiter.connect("tenant:user-" + index, "socket-" + index);
  }
  assert.equal(limiter.userBucketCount, 2);

  now = 5000;
  limiter.connect("tenant:user-new", "socket-new");
  assert.ok(limiter.userBucketCount <= 2);
});

test("an ended conversation cannot rejoin its realtime room", async (t) => {
  mockUsers(t);
  mockLiveChatDb(t);
  const { io, url } = await startRealtime(t);
  const customer = await connectAs(url, customerId, "CUSTOMER", tenantId);
  const agent = await connectAs(url, agentId, "AGENT", tenantId);
  t.after(() => {
    customer.close();
    agent.close();
  });

  const started = await requestChat(customer, "End then open");
  const id = started.conversation?.id;
  assert.ok(id);
  assert.equal((await acceptChat(agent, id!)).ok, true);
  assert.equal((await endChat(agent, id!)).ok, true);

  const opened = await openChat(agent, id!);
  assert.equal(opened.ok, false);
  assert.equal(opened.error, "ended");
  assert.equal((await io.in(liveChatRoom(id!)).fetchSockets()).length, 0);
});
