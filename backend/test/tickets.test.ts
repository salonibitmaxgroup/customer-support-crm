import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createAccessToken } from "@crm/auth";
import { ActivityModel, CommentModel, TenantModel, TicketModel, UserModel } from "@crm/database";
import { createApp } from "../src/app.js";
import { silentLogger, TEST_JWT_SECRET, withServer } from "./helpers.js";

const app = createApp({ jwtSecret: TEST_JWT_SECRET, logger: silentLogger });

const tenantId = "64b7f0c2a1b3c4d5e6f78901";
const otherTenantId = "64b7f0c2a1b3c4d5e6f78904";
const adminId = "64b7f0c2a1b3c4d5e6f78902";
const agentId = "64b7f0c2a1b3c4d5e6f78903";
const customerId = "64b7f0c2a1b3c4d5e6f78905";
const otherCustomerId = "64b7f0c2a1b3c4d5e6f78906";
const ticketId = "64b7f0c2a1b3c4d5e6f78907";

type Role = "ADMIN" | "AGENT" | "CUSTOMER" | "SUPER_ADMIN";

const objectId = (value: string) => ({ toString: () => value });

const userDoc = (id: string, role: Role, tenant?: string) => ({
  _id: objectId(id),
  name: "Test User",
  email: role.toLowerCase() + "@example.com",
  role,
  status: "ACTIVE",
  tenantId: tenant === undefined ? undefined : objectId(tenant),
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
  // Ticket responses enrich related user names with one batched query.
  t.mock.method(UserModel, "find", () => ({ select: async () => [] }));
  // Audit entries are written after each change; tests do not need a database.
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => data);
  if (role !== "SUPER_ADMIN") {
    t.mock.method(TenantModel, "findById", async () => tenantDoc(tenant as string));
  }
};

const request = async (
  baseUrl: string,
  path: string,
  token: string | Promise<string>,
  init: RequestInit = {},
): Promise<Response> =>
  fetch(baseUrl + path, {
    ...init,
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + (await token),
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

// ---------------------------------------------------------------- POST /tickets

test("POST /api/tickets creates a ticket for the authenticated customer", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  let created: Record<string, unknown> | undefined;
  t.mock.method(TicketModel, "create", async (data: Record<string, unknown>) => {
    created = data;
    return ticketDoc(data);
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets", tokenFor(customerId, "CUSTOMER"), {
      method: "POST",
      body: JSON.stringify({ subject: " Printer is broken ", description: "It does not turn on." }),
    });
    assert.equal(response.status, 201);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.id, ticketId);
    assert.equal(body.tenantId, tenantId);
    assert.equal(body.customerId, customerId);
    assert.equal("passwordHash" in body, false);
  });

  assert.equal(created?.tenantId, tenantId);
  assert.equal(created?.customerId, customerId);
  assert.equal(created?.subject, "Printer is broken");
});

test("POST /api/tickets rejects tenantId and customerId in the body", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  t.mock.method(TicketModel, "create", neverCalled("create"));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets", tokenFor(customerId, "CUSTOMER"), {
      method: "POST",
      body: JSON.stringify({
        subject: "Printer is broken",
        description: "It does not turn on.",
        tenantId: otherTenantId,
        customerId: otherCustomerId,
      }),
    });
    assert.equal(response.status, 400);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "VALIDATION_ERROR");
  });
});

test("POST /api/tickets forbids staff from creating tickets", async (t) => {
  mockActor(t, agentId, "AGENT");
  t.mock.method(TicketModel, "create", neverCalled("create"));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets", tokenFor(agentId, "AGENT"), {
      method: "POST",
      body: JSON.stringify({ subject: "Printer is broken", description: "It does not turn on." }),
    });
    assert.equal(response.status, 403);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "FORBIDDEN");
  });
});

test("POST /api/tickets validates required fields", async (t) => {
  mockActor(t, customerId, "CUSTOMER");

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets", tokenFor(customerId, "CUSTOMER"), {
      method: "POST",
      body: JSON.stringify({ description: "No subject" }),
    });
    assert.equal(response.status, 400);
  });
});

test("ticket endpoints reject a super admin without a tenant", async (t) => {
  mockActor(t, adminId, "SUPER_ADMIN", undefined);

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets", tokenFor(adminId, "SUPER_ADMIN"));
    assert.equal(response.status, 403);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "FORBIDDEN");
  });
});

// ----------------------------------------------------------------- GET /tickets

test("GET /api/tickets scopes a customer to their own tickets", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  let filter: Record<string, unknown> | undefined;
  t.mock.method(TicketModel, "find", (value: Record<string, unknown>) => {
    filter = value;
    return chain([ticketDoc()]);
  });
  t.mock.method(TicketModel, "countDocuments", async () => 1);

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets", tokenFor(customerId, "CUSTOMER"));
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.total, 1);
    assert.equal(body.page, 1);
    assert.equal(body.limit, 20);
    assert.equal(body.totalPages, 1);
    assert.equal((body.items as Array<Record<string, unknown>>)[0].id, ticketId);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal(filter?.customerId, customerId);
  assert.equal(filter?.assignedAgentId, undefined);
});

test("GET /api/tickets scopes an agent to assigned tickets", async (t) => {
  mockActor(t, agentId, "AGENT");
  let filter: Record<string, unknown> | undefined;
  t.mock.method(TicketModel, "find", (value: Record<string, unknown>) => {
    filter = value;
    return chain([]);
  });
  t.mock.method(TicketModel, "countDocuments", async () => 0);

  await withServer(app, async (baseUrl) => {
    // A client-supplied assignedAgentId is not part of the query schema.
    const response = await request(
      baseUrl,
      "/api/tickets?assignedAgentId=" + otherCustomerId,
      tokenFor(agentId, "AGENT"),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.totalPages, 0);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal(filter?.assignedAgentId, agentId);
  assert.equal(filter?.customerId, undefined);
});

test("GET /api/tickets gives an agent inbox the last public message", async (t) => {
  mockActor(t, agentId, "AGENT");
  t.mock.method(TicketModel, "find", () =>
    chain([ticketDoc({ assignedAgentId: objectId(agentId) })]),
  );
  t.mock.method(TicketModel, "countDocuments", async () => 1);
  t.mock.method(CommentModel, "aggregate", async () => [
    {
      _id: objectId(ticketId),
      body: "The latest public reply",
      createdAt: new Date("2026-12-02T10:00:00.000Z"),
    },
  ]);

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets", tokenFor(agentId, "AGENT"));
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      items: Array<{ lastMessage?: { body: string; createdAt: string } }>;
    };
    assert.equal(body.items[0].lastMessage?.body, "The latest public reply");
    assert.equal(body.items[0].lastMessage?.createdAt, "2026-12-02T10:00:00.000Z");
  });
});

test("GET /api/tickets lets an admin filter the whole tenant", async (t) => {
  mockActor(t, adminId, "ADMIN");
  let filter: Record<string, unknown> | undefined;
  const calls: Record<string, unknown> = {};
  t.mock.method(TicketModel, "find", (value: Record<string, unknown>) => {
    filter = value;
    return chain([ticketDoc()], (method, callValue) => {
      calls[method] = callValue;
    });
  });
  t.mock.method(TicketModel, "countDocuments", async () => 6);

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/tickets?status=OPEN&priority=HIGH&search=printer.*&page=2&limit=5",
      tokenFor(adminId, "ADMIN"),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.page, 2);
    assert.equal(body.limit, 5);
    assert.equal(body.total, 6);
    assert.equal(body.totalPages, 2);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal(filter?.assignedAgentId, undefined);
  assert.equal(filter?.customerId, undefined);
  assert.equal(filter?.status, "OPEN");
  assert.equal(filter?.priority, "HIGH");
  const or = filter?.$or as Array<Record<string, RegExp>>;
  assert.equal(or[0].subject.source, "printer\\.\\*");
  assert.deepEqual(calls.sort, { createdAt: -1 });
  assert.equal(calls.skip, 5);
  assert.equal(calls.limit, 5);
});

// --------------------------------------------------------------- GET /tickets/:id

test("GET /api/tickets/:id enforces tenant scope and customer ownership", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  let current: unknown = ticketDoc();
  let filter: Record<string, unknown> | undefined;
  t.mock.method(TicketModel, "findOne", (value: Record<string, unknown>) => {
    filter = value;
    return Promise.resolve(current);
  });

  await withServer(app, async (baseUrl) => {
    const base = "/api/tickets/" + ticketId;
    const token = tokenFor(customerId, "CUSTOMER");

    let response = await request(baseUrl, base, token);
    assert.equal(response.status, 200);

    current = ticketDoc({ customerId: objectId(otherCustomerId) });
    response = await request(baseUrl, base, token);
    assert.equal(response.status, 404);

    current = null;
    response = await request(baseUrl, base, token);
    assert.equal(response.status, 404);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal(filter?._id, ticketId);
});

test("GET /api/tickets/:id enforces agent assignment", async (t) => {
  mockActor(t, agentId, "AGENT");
  let current: unknown = ticketDoc({ assignedAgentId: objectId(agentId) });
  t.mock.method(TicketModel, "findOne", () => Promise.resolve(current));

  await withServer(app, async (baseUrl) => {
    const base = "/api/tickets/" + ticketId;
    const token = tokenFor(agentId, "AGENT");

    let response = await request(baseUrl, base, token);
    assert.equal(response.status, 200);

    current = ticketDoc();
    response = await request(baseUrl, base, token);
    assert.equal(response.status, 404);
  });
});

test("GET /api/tickets/:id rejects a malformed id", async (t) => {
  mockActor(t, adminId, "ADMIN");

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets/not-an-id", tokenFor(adminId, "ADMIN"));
    assert.equal(response.status, 400);
  });
});

// ------------------------------------------------------------- PATCH /tickets/:id

test("PATCH /api/tickets/:id lets a customer update their description", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  let filter: Record<string, unknown> | undefined;
  let update: Record<string, unknown> | undefined;
  t.mock.method(TicketModel, "findOneAndUpdate", async (f: Record<string, unknown>, u: Record<string, unknown>) => {
    filter = f;
    update = u;
    return ticketDoc({ description: "More details" });
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/tickets/" + ticketId,
      tokenFor(customerId, "CUSTOMER"),
      { method: "PATCH", body: JSON.stringify({ description: "More details" }) },
    );
    assert.equal(response.status, 200);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal((update?.$set as Record<string, unknown>).description, "More details");
});

test("PATCH /api/tickets/:id forbids a customer from changing status", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  t.mock.method(TicketModel, "findOneAndUpdate", neverCalled("findOneAndUpdate"));

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/tickets/" + ticketId,
      tokenFor(customerId, "CUSTOMER"),
      { method: "PATCH", body: JSON.stringify({ status: "CLOSED" }) },
    );
    assert.equal(response.status, 403);
  });
});

test("PATCH /api/tickets/:id sets resolvedAt when an admin resolves a ticket", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc({ status: "OPEN" }));
  let update: Record<string, unknown> | undefined;
  t.mock.method(TicketModel, "findOneAndUpdate", async (_f: unknown, u: Record<string, unknown>) => {
    update = u;
    return ticketDoc({ status: "RESOLVED", resolvedAt: new Date() });
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets/" + ticketId, tokenFor(adminId, "ADMIN"), {
      method: "PATCH",
      body: JSON.stringify({ status: "RESOLVED" }),
    });
    assert.equal(response.status, 200);
  });

  const set = update?.$set as Record<string, unknown>;
  assert.equal(set.status, "RESOLVED");
  assert.ok(set.resolvedAt instanceof Date);
});

test("PATCH /api/tickets/:id clears resolvedAt when a ticket leaves RESOLVED", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(TicketModel, "findOne", async () =>
    ticketDoc({ status: "RESOLVED", resolvedAt: new Date() }),
  );
  let update: Record<string, unknown> | undefined;
  t.mock.method(TicketModel, "findOneAndUpdate", async (_f: unknown, u: Record<string, unknown>) => {
    update = u;
    return ticketDoc({ status: "OPEN" });
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets/" + ticketId, tokenFor(adminId, "ADMIN"), {
      method: "PATCH",
      body: JSON.stringify({ status: "OPEN" }),
    });
    assert.equal(response.status, 200);
  });

  assert.equal((update?.$unset as Record<string, unknown>).resolvedAt, 1);
});

test("PATCH /api/tickets/:id rejects tenantId and customerId", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(TicketModel, "findOne", neverCalled("findOne"));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets/" + ticketId, tokenFor(adminId, "ADMIN"), {
      method: "PATCH",
      body: JSON.stringify({ tenantId: otherTenantId }),
    });
    assert.equal(response.status, 400);
  });
});

test("PATCH /api/tickets/:id hides tickets an agent is not assigned to", async (t) => {
  mockActor(t, agentId, "AGENT");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  t.mock.method(TicketModel, "findOneAndUpdate", neverCalled("findOneAndUpdate"));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets/" + ticketId, tokenFor(agentId, "AGENT"), {
      method: "PATCH",
      body: JSON.stringify({ status: "IN_PROGRESS" }),
    });
    assert.equal(response.status, 404);
  });
});

test("PATCH /api/tickets/:id lets an assigned agent change the status", async (t) => {
  mockActor(t, agentId, "AGENT");
  t.mock.method(TicketModel, "findOne", async () =>
    ticketDoc({ assignedAgentId: objectId(agentId), status: "OPEN" }),
  );
  let update: Record<string, unknown> | undefined;
  t.mock.method(TicketModel, "findOneAndUpdate", async (_f: unknown, u: Record<string, unknown>) => {
    update = u;
    return ticketDoc({ assignedAgentId: objectId(agentId), status: "IN_PROGRESS" });
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/tickets/" + ticketId,
      tokenFor(agentId, "AGENT"),
      { method: "PATCH", body: JSON.stringify({ status: "IN_PROGRESS" }) },
    );
    assert.equal(response.status, 200);
  });

  assert.equal((update?.$set as Record<string, unknown>).status, "IN_PROGRESS");
});

test("PATCH /api/tickets/:id forbids an agent from changing priority or details", async (t) => {
  mockActor(t, agentId, "AGENT");
  t.mock.method(TicketModel, "findOne", async () =>
    ticketDoc({ assignedAgentId: objectId(agentId) }),
  );
  t.mock.method(TicketModel, "findOneAndUpdate", neverCalled("findOneAndUpdate"));

  await withServer(app, async (baseUrl) => {
    const token = tokenFor(agentId, "AGENT");
    for (const payload of [{ priority: "HIGH" }, { subject: "Changed" }, { description: "Changed" }]) {
      const response = await request(baseUrl, "/api/tickets/" + ticketId, token, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      assert.equal(response.status, 403, JSON.stringify(payload));
    }
  });
});

// -------------------------------------------------------- PATCH /tickets/:id/assign

test("PATCH /api/tickets/:id/assign lets an admin assign an active tenant agent", async (t) => {
  mockActor(t, adminId, "ADMIN");
  let agentFilter: Record<string, unknown> | undefined;
  t.mock.method(UserModel, "findOne", async (value: Record<string, unknown>) => {
    agentFilter = value;
    return userDoc(agentId, "AGENT");
  });
  let ticketFilter: Record<string, unknown> | undefined;
  let update: Record<string, unknown> | undefined;
  t.mock.method(TicketModel, "findOneAndUpdate", async (f: Record<string, unknown>, u: Record<string, unknown>) => {
    ticketFilter = f;
    update = u;
    return ticketDoc({ assignedAgentId: objectId(agentId), assignedAt: new Date() });
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/tickets/" + ticketId + "/assign",
      tokenFor(adminId, "ADMIN"),
      { method: "PATCH", body: JSON.stringify({ assignedAgentId: agentId }) },
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.assignedAgentId, agentId);
  });

  assert.equal(agentFilter?.tenantId, tenantId);
  assert.equal(agentFilter?.role, "AGENT");
  assert.equal(agentFilter?.status, "ACTIVE");
  assert.equal(ticketFilter?.tenantId, tenantId);
  const set = update?.$set as Record<string, unknown>;
  assert.equal((set.assignedAgentId as { toString(): string }).toString(), agentId);
  assert.ok(set.assignedAt instanceof Date);
});

test("PATCH /api/tickets/:id/assign forbids non-admin roles", async (t) => {
  mockActor(t, agentId, "AGENT");
  t.mock.method(TicketModel, "findOneAndUpdate", neverCalled("findOneAndUpdate"));

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/tickets/" + ticketId + "/assign",
      tokenFor(agentId, "AGENT"),
      { method: "PATCH", body: JSON.stringify({ assignedAgentId: agentId }) },
    );
    assert.equal(response.status, 403);
  });
});

test("PATCH /api/tickets/:id/assign rejects an agent from another tenant", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(UserModel, "findOne", async () => null);
  t.mock.method(TicketModel, "findOneAndUpdate", neverCalled("findOneAndUpdate"));

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/tickets/" + ticketId + "/assign",
      tokenFor(adminId, "ADMIN"),
      { method: "PATCH", body: JSON.stringify({ assignedAgentId: agentId }) },
    );
    assert.equal(response.status, 400);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "INVALID_AGENT");
  });
});

test("PATCH /api/tickets/:id/assign hides a ticket outside the tenant", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(UserModel, "findOne", async () => userDoc(agentId, "AGENT"));
  t.mock.method(TicketModel, "findOneAndUpdate", async () => null);

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/tickets/" + ticketId + "/assign",
      tokenFor(adminId, "ADMIN"),
      { method: "PATCH", body: JSON.stringify({ assignedAgentId: agentId }) },
    );
    assert.equal(response.status, 404);
  });
});

test("PATCH /api/tickets/:id/assign validates the agent id", async (t) => {
  mockActor(t, adminId, "ADMIN");

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/tickets/" + ticketId + "/assign",
      tokenFor(adminId, "ADMIN"),
      { method: "PATCH", body: JSON.stringify({ assignedAgentId: "bad-id" }) },
    );
    assert.equal(response.status, 400);
  });
});
// ---------------------------------------- Ticket relationships and admin creation

test("POST /api/tickets lets an admin create a ticket for a same-tenant customer", async (t) => {
  mockActor(t, adminId, "ADMIN");
  let customerFilter: Record<string, unknown> | undefined;
  t.mock.method(UserModel, "findOne", async (value: Record<string, unknown>) => {
    customerFilter = value;
    return userDoc(customerId, "CUSTOMER");
  });
  let created: Record<string, unknown> | undefined;
  t.mock.method(TicketModel, "create", async (data: Record<string, unknown>) => {
    created = data;
    return ticketDoc(data);
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets", tokenFor(adminId, "ADMIN"), {
      method: "POST",
      body: JSON.stringify({
        subject: "Printer is broken",
        description: "It does not turn on.",
        customerId,
      }),
    });
    assert.equal(response.status, 201);
  });

  assert.equal(customerFilter?.tenantId, tenantId);
  assert.equal(customerFilter?.role, "CUSTOMER");
  assert.equal(created?.customerId, customerId);
});

test("POST /api/tickets rejects an admin ticket for a customer outside the tenant", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(UserModel, "findOne", async () => null);
  t.mock.method(TicketModel, "create", neverCalled("create"));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets", tokenFor(adminId, "ADMIN"), {
      method: "POST",
      body: JSON.stringify({
        subject: "Printer is broken",
        description: "It does not turn on.",
        customerId: otherCustomerId,
      }),
    });
    assert.equal(response.status, 400);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "INVALID_CUSTOMER");
  });
});

test("POST /api/tickets requires a customer when an admin creates a ticket", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(TicketModel, "create", neverCalled("create"));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets", tokenFor(adminId, "ADMIN"), {
      method: "POST",
      body: JSON.stringify({ subject: "Printer is broken", description: "It does not turn on." }),
    });
    assert.equal(response.status, 400);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "CUSTOMER_REQUIRED");
  });
});

test("a customer cannot create a ticket for another customer", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  t.mock.method(TicketModel, "create", neverCalled("create"));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets", tokenFor(customerId, "CUSTOMER"), {
      method: "POST",
      body: JSON.stringify({
        subject: "Printer is broken",
        description: "It does not turn on.",
        customerId: otherCustomerId,
      }),
    });
    assert.equal(response.status, 403);
  });
});

test("ticket responses include the customer and assigned agent summaries", async (t) => {
  t.mock.method(UserModel, "findById", async () => userDoc(adminId, "ADMIN", tenantId));
  t.mock.method(TenantModel, "findById", async () => tenantDoc());
  t.mock.method(TicketModel, "findOne", async () =>
    ticketDoc({ assignedAgentId: objectId(agentId) }),
  );
  const requestedIds: unknown[] = [];
  t.mock.method(UserModel, "find", (value: Record<string, unknown>) => {
    requestedIds.push(value._id);
    return {
      select: async () => [userDoc(customerId, "CUSTOMER"), userDoc(agentId, "AGENT")],
    };
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets/" + ticketId, tokenFor(adminId, "ADMIN"));
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    const customer = body.customer as Record<string, unknown>;
    const assignedAgent = body.assignedAgent as Record<string, unknown>;
    assert.equal(customer.id, customerId);
    assert.equal(customer.email, "customer@example.com");
    assert.equal(assignedAgent.id, agentId);
    assert.equal(assignedAgent.email, "agent@example.com");
  });

  const inIds = (requestedIds[0] as { $in: string[] }).$in;
  assert.deepEqual([...inIds].sort(), [customerId, agentId].sort());
});

test("an unassigned ticket response has no assigned agent summary", async (t) => {
  t.mock.method(UserModel, "findById", async () => userDoc(adminId, "ADMIN", tenantId));
  t.mock.method(TenantModel, "findById", async () => tenantDoc());
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  t.mock.method(UserModel, "find", () => ({
    select: async () => [userDoc(customerId, "CUSTOMER")],
  }));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/tickets/" + ticketId, tokenFor(adminId, "ADMIN"));
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal((body.customer as Record<string, unknown>).id, customerId);
    assert.equal("assignedAgent" in body, false);
  });
});


