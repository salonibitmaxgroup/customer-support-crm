import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createAccessToken } from "@crm/auth";
import { ActivityModel, TenantModel, TicketModel, UserModel } from "@crm/database";
import { createApp } from "../src/app.js";
import { silentLogger, TEST_JWT_SECRET, withServer } from "./helpers.js";

const app = createApp({ jwtSecret: TEST_JWT_SECRET, logger: silentLogger });

const tenantId = "64b7f0c2a1b3c4d5e6f78901";
const otherTenantId = "64b7f0c2a1b3c4d5e6f78904";
const adminId = "64b7f0c2a1b3c4d5e6f78902";
const agentId = "64b7f0c2a1b3c4d5e6f78903";
const customerId = "64b7f0c2a1b3c4d5e6f78905";
const ticketId = "64b7f0c2a1b3c4d5e6f78907";
const activityId = "64b7f0c2a1b3c4d5e6f78908";

type Role = "ADMIN" | "AGENT" | "CUSTOMER" | "SUPER_ADMIN";

const objectId = (value: string) => ({ toString: () => value });

const userDoc = (id: string, role: Role, tenant?: string, extra: Record<string, unknown> = {}) => ({
  _id: objectId(id),
  name: "Test " + role,
  email: role.toLowerCase() + "@example.com",
  role,
  status: "ACTIVE",
  tenantId: tenant === undefined ? undefined : objectId(tenant),
  ...extra,
});

const tenantDoc = (id: string = tenantId, status = "ACTIVE") => ({
  _id: objectId(id),
  name: "Acme",
  slug: "acme",
  status,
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

const activityDoc = (overrides: Record<string, unknown> = {}) => ({
  _id: objectId(activityId),
  tenantId: objectId(tenantId),
  ticketId: objectId(ticketId),
  actorId: objectId(adminId),
  action: "TICKET_STATUS_CHANGED",
  entityType: "TICKET",
  entityId: objectId(ticketId),
  description: "Status changed from OPEN to IN_PROGRESS",
  changes: [{ field: "status", from: "OPEN", to: "IN_PROGRESS" }],
  createdAt: new Date("2026-12-01T10:00:00.000Z"),
  updatedAt: new Date("2026-12-01T10:00:00.000Z"),
  ...overrides,
});

const tokenFor = (userId: string, role: Role, tenant: string | undefined = tenantId) =>
  createAccessToken(
    role === "SUPER_ADMIN" ? { userId, role } : { userId, role, tenantId: tenant },
    TEST_JWT_SECRET,
  );

const mockActor = (
  t: TestContext,
  id: string,
  role: Role,
  tenant: string | undefined = tenantId,
) => {
  const effectiveTenant = role === "SUPER_ADMIN" ? undefined : tenant;
  t.mock.method(UserModel, "findById", async () => userDoc(id, role, effectiveTenant));
  if (role !== "SUPER_ADMIN") {
    t.mock.method(TenantModel, "findById", async () => tenantDoc(tenant as string));
  }
};

const captureActivities = (t: TestContext) => {
  const entries: Array<Record<string, unknown>> = [];
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => {
    entries.push(data);
    return data;
  });
  return entries;
};

const request = async (
  baseUrl: string,
  path: string,
  token: string | Promise<string> | null,
  init: RequestInit = {},
): Promise<Response> =>
  fetch(baseUrl + path, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(token === null ? {} : { authorization: "Bearer " + (await token) }),
      ...(init.headers ?? {}),
    },
  });

const chain = (rows: unknown[], record?: (method: string, value: unknown) => void) => {
  const result = {
    sort: (value: unknown) => {
      record?.("sort", value);
      return result;
    },
    skip: (value: unknown) => {
      record?.("skip", value);
      return result;
    },
    limit: (value: unknown) => {
      record?.("limit", value);
      return result;
    },
    then: (resolve: (value: unknown[]) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(rows).then(resolve, reject),
  };
  return result;
};

const neverCalled = (name: string) => async () => {
  throw new Error(name + " must not be called");
};

// ------------------------------------------------------------- Audit generation

test("ticket creation records an activity with server-set actor and tenant", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  t.mock.method(TicketModel, "create", async (data: Record<string, unknown>) => ticketDoc(data));
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));
  const entries = captureActivities(t);

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets", tokenFor(customerId, "CUSTOMER"), {
      method: "POST",
      body: JSON.stringify({ subject: "Printer is broken", description: "It does not turn on." }),
    });
    assert.equal(response.status, 201);
  });

  assert.equal(entries.length, 1);
  assert.equal(entries[0].action, "TICKET_CREATED");
  assert.equal(entries[0].actorId, customerId);
  assert.equal(entries[0].tenantId, tenantId);
  assert.equal(entries[0].entityType, "TICKET");
  assert.equal(String(entries[0].entityId), ticketId);
});

test("ticket assignment records an activity", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(UserModel, "findOne", async () => userDoc(agentId, "AGENT"));
  t.mock.method(TicketModel, "findOneAndUpdate", async () =>
    ticketDoc({ assignedAgentId: objectId(agentId) }),
  );
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));
  const entries = captureActivities(t);

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets/" + ticketId + "/assign", tokenFor(adminId, "ADMIN"), {
      method: "PATCH",
      body: JSON.stringify({ assignedAgentId: agentId }),
    });
    assert.equal(response.status, 200);
  });

  assert.equal(entries.length, 1);
  assert.equal(entries[0].action, "TICKET_ASSIGNED");
  assert.equal(entries[0].actorId, adminId);
  assert.match(String(entries[0].description), /Test AGENT/);
});

test("ticket status and priority changes record activities", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc({ status: "OPEN", priority: "NORMAL" }));
  t.mock.method(TicketModel, "findOneAndUpdate", async (_f: unknown, update: Record<string, unknown>) => {
    const set = update.$set as Record<string, unknown>;
    return ticketDoc({ status: set.status, priority: set.priority });
  });
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));
  const entries = captureActivities(t);

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets/" + ticketId, tokenFor(adminId, "ADMIN"), {
      method: "PATCH",
      body: JSON.stringify({ status: "IN_PROGRESS", priority: "HIGH" }),
    });
    assert.equal(response.status, 200);
  });

  assert.equal(entries.length, 2);
  const statusEntry = entries.find((entry) => entry.action === "TICKET_STATUS_CHANGED");
  const priorityEntry = entries.find((entry) => entry.action === "TICKET_PRIORITY_CHANGED");
  assert.deepEqual(statusEntry?.changes, [{ field: "status", from: "OPEN", to: "IN_PROGRESS" }]);
  assert.deepEqual(priorityEntry?.changes, [
    { field: "priority", from: "NORMAL", to: "HIGH" },
  ]);
});

test("a ticket update with unchanged fields records nothing", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc({ status: "OPEN" }));
  t.mock.method(TicketModel, "findOneAndUpdate", async () => ticketDoc({ status: "OPEN" }));
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));
  const entries = captureActivities(t);

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets/" + ticketId, tokenFor(adminId, "ADMIN"), {
      method: "PATCH",
      body: JSON.stringify({ status: "OPEN" }),
    });
    assert.equal(response.status, 200);
  });

  assert.equal(entries.length, 0);
});

test("customer creation and update record activities without password data", async (t) => {
  mockActor(t, adminId, "ADMIN");
  let findOneResult: unknown = null;
  t.mock.method(UserModel, "findOne", () => Promise.resolve(findOneResult));
  t.mock.method(UserModel, "create", async (data: Record<string, unknown>) => ({
    _id: objectId(customerId),
    tenantId: objectId(tenantId),
    name: data.name,
    email: data.email,
    status: "ACTIVE",
    role: "CUSTOMER",
    passwordHash: data.passwordHash,
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
  t.mock.method(UserModel, "findOneAndUpdate", async () => ({
    _id: objectId(customerId),
    tenantId: objectId(tenantId),
    name: "Renamed",
    email: "customer@example.com",
    status: "ACTIVE",
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
  const entries = captureActivities(t);

  await withServer(app, async (baseUrl) => {
    const token = tokenFor(adminId, "ADMIN");
    let response = await request(baseUrl, "/api/customers", token, {
      method: "POST",
      body: JSON.stringify({
        name: "Demo Customer",
        email: "customer@example.com",
        password: "Str0ngPass#1",
      }),
    });
    assert.equal(response.status, 201);

    findOneResult = {
      _id: objectId(customerId),
      tenantId: objectId(tenantId),
      name: "Demo Customer",
      email: "customer@example.com",
      status: "ACTIVE",
    };
    response = await request(baseUrl, "/api/customers/" + customerId, token, {
      method: "PATCH",
      body: JSON.stringify({ name: "Renamed" }),
    });
    assert.equal(response.status, 200);
  });

  assert.equal(entries.length, 2);
  assert.equal(entries[0].action, "CUSTOMER_CREATED");
  assert.equal(entries[1].action, "CUSTOMER_UPDATED");
  assert.deepEqual(entries[1].changes, [{ field: "name", from: "Demo Customer", to: "Renamed" }]);
  const serialized = JSON.stringify(entries);
  assert.equal(serialized.includes("Str0ngPass#1"), false);
  assert.equal(serialized.includes("passwordHash"), false);
});

test("agent creation and update record activities", async (t) => {
  mockActor(t, adminId, "ADMIN");
  let findOneResult: unknown = null;
  t.mock.method(UserModel, "findOne", () => Promise.resolve(findOneResult));
  t.mock.method(UserModel, "create", async (data: Record<string, unknown>) => ({
    _id: objectId(agentId),
    tenantId: objectId(tenantId),
    name: data.name,
    email: data.email,
    status: "ACTIVE",
    role: "AGENT",
    passwordHash: data.passwordHash,
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
  t.mock.method(UserModel, "findOneAndUpdate", async () => ({
    _id: objectId(agentId),
    tenantId: objectId(tenantId),
    name: "Renamed",
    email: "agent@example.com",
    status: "ACTIVE",
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
  const entries = captureActivities(t);

  await withServer(app, async (baseUrl) => {
    const token = tokenFor(adminId, "ADMIN");
    let response = await request(baseUrl, "/api/agents", token, {
      method: "POST",
      body: JSON.stringify({
        name: "Demo Agent",
        email: "agent@example.com",
        password: "Str0ngPass#1",
      }),
    });
    assert.equal(response.status, 201);

    findOneResult = {
      _id: objectId(agentId),
      tenantId: objectId(tenantId),
      name: "Demo Agent",
      email: "agent@example.com",
      status: "ACTIVE",
    };
    response = await request(baseUrl, "/api/agents/" + agentId, token, {
      method: "PATCH",
      body: JSON.stringify({ name: "Renamed" }),
    });
    assert.equal(response.status, 200);
  });

  assert.equal(entries.length, 2);
  assert.equal(entries[0].action, "AGENT_CREATED");
  assert.equal(entries[1].action, "AGENT_UPDATED");
});

// ---------------------------------------------------------------- Read endpoints

test("ticket activities are tenant-scoped and reject cross-tenant ids", async (t) => {
  mockActor(t, adminId, "ADMIN");
  let filter: Record<string, unknown> | undefined;
  t.mock.method(TicketModel, "findOne", (value: Record<string, unknown>) => {
    filter = value;
    return Promise.resolve(null);
  });
  t.mock.method(ActivityModel, "find", neverCalled("find"));

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/tickets/" + ticketId + "/activities",
      tokenFor(adminId, "ADMIN"),
    );
    assert.equal(response.status, 404);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "NOT_FOUND");
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal(filter?._id, ticketId);
});

test("an agent cannot read activities of an unassigned ticket", async (t) => {
  mockActor(t, agentId, "AGENT");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  t.mock.method(ActivityModel, "find", neverCalled("find"));

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/tickets/" + ticketId + "/activities",
      tokenFor(agentId, "AGENT"),
    );
    assert.equal(response.status, 404);
  });
});

test("a customer only sees customer-visible ticket activities", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  t.mock.method(TicketModel, "findOne", async () =>
    ticketDoc({ customerId: objectId(customerId) }),
  );
  let filter: Record<string, unknown> | undefined;
  t.mock.method(ActivityModel, "find", (value: Record<string, unknown>) => {
    filter = value;
    return chain([activityDoc()]);
  });
  t.mock.method(ActivityModel, "countDocuments", async () => 1);
  t.mock.method(UserModel, "find", () => ({
    select: async () => [
      userDoc(adminId, "ADMIN", tenantId, { passwordHash: "secret-hash" }),
    ],
  }));

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/tickets/" + ticketId + "/activities",
      tokenFor(customerId, "CUSTOMER"),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    const item = (body.items as Array<Record<string, unknown>>)[0];
    assert.equal((item.actor as Record<string, unknown>).id, adminId);
    assert.equal(JSON.stringify(body).includes("passwordHash"), false);
    assert.equal(JSON.stringify(body).includes("secret-hash"), false);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal(filter?.ticketId, ticketId);
  const actions = (filter?.action as { $in: string[] }).$in;
  assert.equal(actions.includes("TICKET_ASSIGNED"), false);
  assert.equal(actions.includes("TICKET_STATUS_CHANGED"), true);
});

test("an admin reads ticket activities newest first with pagination", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  let filter: Record<string, unknown> | undefined;
  const calls: Record<string, unknown> = {};
  t.mock.method(ActivityModel, "find", (value: Record<string, unknown>) => {
    filter = value;
    return chain([activityDoc()], (method, callValue) => {
      calls[method] = callValue;
    });
  });
  t.mock.method(ActivityModel, "countDocuments", async () => 25);
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/tickets/" + ticketId + "/activities?page=2&limit=10",
      tokenFor(adminId, "ADMIN"),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.page, 2);
    assert.equal(body.total, 25);
    assert.equal(body.totalPages, 3);
  });

  assert.equal(filter?.action, undefined);
  assert.deepEqual(calls.sort, { createdAt: -1 });
  assert.equal(calls.skip, 10);
  assert.equal(calls.limit, 10);
});

test("the admin activity feed filters by entityType, action and actorId", async (t) => {
  mockActor(t, adminId, "ADMIN");
  let filter: Record<string, unknown> | undefined;
  t.mock.method(ActivityModel, "find", (value: Record<string, unknown>) => {
    filter = value;
    return chain([activityDoc()]);
  });
  t.mock.method(ActivityModel, "countDocuments", async () => 1);
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/activities?entityType=CUSTOMER&action=CUSTOMER_UPDATED&actorId=" + adminId,
      tokenFor(adminId, "ADMIN"),
    );
    assert.equal(response.status, 200);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal(filter?.entityType, "CUSTOMER");
  assert.equal(filter?.action, "CUSTOMER_UPDATED");
  assert.equal(filter?.actorId, adminId);
});

test("the admin activity feed is forbidden for non-admins", async (t) => {
  mockActor(t, agentId, "AGENT");

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/activities", tokenFor(agentId, "AGENT"));
    assert.equal(response.status, 403);
  });
});

test("activity queries validate ids and pagination limits", async (t) => {
  mockActor(t, adminId, "ADMIN");

  await withServer(app, async (baseUrl) => {
    const token = tokenFor(adminId, "ADMIN");
    let response = await request(baseUrl, "/api/tickets/not-an-id/activities", token);
    assert.equal(response.status, 400);

    response = await request(baseUrl, "/api/activities?limit=101", token);
    assert.equal(response.status, 400);

    response = await request(baseUrl, "/api/activities?actorId=bad", token);
    assert.equal(response.status, 400);
  });
});

test("activity records cannot be updated or deleted through the API", async (t) => {
  mockActor(t, adminId, "ADMIN");

  await withServer(app, async (baseUrl) => {
    const token = tokenFor(adminId, "ADMIN");
    const patch = await request(baseUrl, "/api/activities/" + activityId, token, {
      method: "PATCH",
      body: JSON.stringify({ description: "rewritten" }),
    });
    assert.equal(patch.status, 404);

    const remove = await request(baseUrl, "/api/activities/" + activityId, token, {
      method: "DELETE",
    });
    assert.equal(remove.status, 404);
  });
});
