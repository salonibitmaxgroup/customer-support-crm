import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createAccessToken } from "@crm/auth";
import { ActivityModel, TeamModel, TenantModel, TicketModel, UserModel } from "@crm/database";
import { createApp } from "../src/app.js";
import { silentLogger, TEST_JWT_SECRET, withServer } from "./helpers.js";

const app = createApp({ jwtSecret: TEST_JWT_SECRET, logger: silentLogger });

const tenantId = "64b7f0c2a1b3c4d5e6f78901";
const otherTenantId = "64b7f0c2a1b3c4d5e6f78904";
const adminId = "64b7f0c2a1b3c4d5e6f78902";
const agentId = "64b7f0c2a1b3c4d5e6f78903";
const teamId = "64b7f0c2a1b3c4d5e6f78905";
const ticketId = "64b7f0c2a1b3c4d5e6f78906";

type Role = "ADMIN" | "AGENT" | "CUSTOMER" | "SUPER_ADMIN";

const objectId = (value: string) => ({ toString: () => value });

const userDoc = (id: string, role: Role, overrides: Record<string, unknown> = {}) => ({
  _id: objectId(id),
  name: role === "ADMIN" ? "Admin User" : "Test User",
  email: role.toLowerCase() + "@example.com",
  role,
  status: "ACTIVE",
  tenantId: objectId(tenantId),
  createdAt: new Date("2026-12-01T10:00:00.000Z"),
  updatedAt: new Date("2026-12-01T10:00:00.000Z"),
  save: async () => undefined,
  ...overrides,
});

const tenantDoc = () => ({
  _id: objectId(tenantId),
  name: "Acme",
  slug: "acme",
  status: "ACTIVE",
});

const teamDoc = (overrides: Record<string, unknown> = {}) => ({
  _id: objectId(teamId),
  tenantId: objectId(tenantId),
  name: "Support",
  description: "Front line",
  status: "ACTIVE",
  memberIds: [],
  createdAt: new Date("2026-12-01T10:00:00.000Z"),
  updatedAt: new Date("2026-12-01T10:00:00.000Z"),
  save: async () => undefined,
  ...overrides,
});

const ticketDoc = (overrides: Record<string, unknown> = {}) => ({
  _id: objectId(ticketId),
  tenantId: objectId(tenantId),
  subject: "Printer is broken",
  description: "It does not turn on.",
  status: "OPEN",
  priority: "NORMAL",
  channel: "WEB",
  customerId: objectId("64b7f0c2a1b3c4d5e6f78907"),
  createdAt: new Date("2026-12-01T10:00:00.000Z"),
  updatedAt: new Date("2026-12-01T10:00:00.000Z"),
  ...overrides,
});

const tokenFor = (userId: string, role: Role, tenant: string | undefined = tenantId) =>
  createAccessToken(
    role === "SUPER_ADMIN" ? { userId, role } : { userId, role, tenantId: tenant },
    TEST_JWT_SECRET,
  );

const mockActor = (t: TestContext, id: string, role: Role) => {
  t.mock.method(UserModel, "findById", async () => userDoc(id, role));
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => data);
  t.mock.method(TenantModel, "findById", async () => tenantDoc());
};

const chain = (rows: unknown[]) => {
  const result = {
    sort: () => result,
    skip: () => result,
    limit: () => result,
    select: async () => rows,
    then: (resolve: (value: unknown[]) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(rows).then(resolve, reject),
  };
  return result;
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

// ------------------------------------------------------------------ access

test("admin endpoints are forbidden for agents and customers", async (t) => {
  mockActor(t, agentId, "AGENT");
  await withServer(app, async (baseUrl) => {
    for (const path of ["/api/admin/users", "/api/admin/overview", "/api/admin/teams", "/api/admin/routing"]) {
      const response = await request(baseUrl, path, tokenFor(agentId, "AGENT"));
      assert.equal(response.status, 403, path);
    }
  });
});

test("a super admin without a tenant cannot use the admin API", async (t) => {
  t.mock.method(UserModel, "findById", async () => userDoc(adminId, "SUPER_ADMIN", { tenantId: undefined }));
  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/admin/users", tokenFor(adminId, "SUPER_ADMIN", undefined));
    assert.equal(response.status, 403);
  });
});

// ------------------------------------------------------------------ users

test("GET /api/admin/users lists tenant users without password hashes", async (t) => {
  mockActor(t, adminId, "ADMIN");
  let filter: Record<string, unknown> | undefined;
  t.mock.method(UserModel, "find", (value: Record<string, unknown>) => {
    filter = value;
    return chain([userDoc(adminId, "ADMIN"), userDoc(agentId, "AGENT")]);
  });
  t.mock.method(UserModel, "countDocuments", async () => 2);

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/admin/users?limit=10", tokenFor(adminId, "ADMIN"));
    assert.equal(response.status, 200);
    const body = (await response.json()) as { items: Array<Record<string, unknown>>; total: number };
    assert.equal(body.total, 2);
    assert.equal(body.items.length, 2);
    assert.equal("passwordHash" in body.items[0]!, false);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.deepEqual(filter?.role, { $ne: "SUPER_ADMIN" });
});

test("POST /api/admin/users rejects SUPER_ADMIN and unknown roles", async (t) => {
  mockActor(t, adminId, "ADMIN");
  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/admin/users", tokenFor(adminId, "ADMIN"), {
      method: "POST",
      body: JSON.stringify({
        name: "Bad Admin",
        email: "bad@example.com",
        password: "Str0ngPass#1",
        role: "SUPER_ADMIN",
      }),
    });
    assert.equal(response.status, 400);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "VALIDATION_ERROR");
  });
});

test("an admin cannot remove their own admin role", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(UserModel, "findOne", async () => userDoc(adminId, "ADMIN"));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/admin/users/" + adminId, tokenFor(adminId, "ADMIN"), {
      method: "PATCH",
      body: JSON.stringify({ role: "AGENT" }),
    });
    assert.equal(response.status, 400);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "SELF_ROLE");
  });
});

test("the last active administrator cannot be deactivated", async (t) => {
  mockActor(t, adminId, "ADMIN");
  const otherAdminId = "64b7f0c2a1b3c4d5e6f78908";
  t.mock.method(UserModel, "findOne", async () => userDoc(otherAdminId, "ADMIN"));
  t.mock.method(UserModel, "countDocuments", async () => 0);

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/admin/users/" + otherAdminId, tokenFor(adminId, "ADMIN"), {
      method: "PATCH",
      body: JSON.stringify({ status: "SUSPENDED" }),
    });
    assert.equal(response.status, 409);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "LAST_ADMIN");
  });
});

test("a user from another tenant is hidden as not found", async (t) => {
  mockActor(t, adminId, "ADMIN");
  let filter: Record<string, unknown> | undefined;
  t.mock.method(UserModel, "findOne", async (value: Record<string, unknown>) => {
    filter = value;
    return null;
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/admin/users/" + agentId, tokenFor(adminId, "ADMIN"));
    assert.equal(response.status, 404);
  });

  assert.equal(filter?.tenantId, tenantId);
});

// ------------------------------------------------------------------ teams

test("a team cannot contain an agent from another tenant or an inactive agent", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(TeamModel, "findOne", async () => teamDoc());
  let agentFilter: Record<string, unknown> | undefined;
  t.mock.method(UserModel, "find", (value: Record<string, unknown>) => {
    agentFilter = value;
    return chain([]);
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/admin/teams/" + teamId + "/members",
      tokenFor(adminId, "ADMIN"),
      { method: "POST", body: JSON.stringify({ agentId }) },
    );
    assert.equal(response.status, 400);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "INVALID_MEMBER");
  });

  assert.equal(agentFilter?.tenantId, tenantId);
  assert.equal(agentFilter?.role, "AGENT");
  assert.equal(agentFilter?.status, "ACTIVE");
});

// ------------------------------------------------------------------ routing

test("routing settings reject agents outside the tenant", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(UserModel, "find", () => chain([]));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/admin/routing", tokenFor(adminId, "ADMIN"), {
      method: "PUT",
      body: JSON.stringify({
        defaultAssignment: "DEFAULT_AGENT",
        defaultAgentId: agentId,
        priorityRules: [],
        channelRules: [],
        unassignedHandling: "QUEUE",
      }),
    });
    assert.equal(response.status, 400);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "INVALID_AGENT");
  });
});

// ------------------------------------------------------------------ tickets

test("an admin can unassign a ticket and the change is audited", async (t) => {
  mockActor(t, adminId, "ADMIN");
  let filter: Record<string, unknown> | undefined;
  let update: Record<string, unknown> | undefined;
  let activity: Record<string, unknown> | undefined;
  t.mock.method(TicketModel, "findOneAndUpdate", async (f: Record<string, unknown>, u: Record<string, unknown>) => {
    filter = f;
    update = u;
    return ticketDoc();
  });
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => {
    activity = data;
    return data;
  });
  t.mock.method(UserModel, "find", () => chain([]));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/admin/tickets/" + ticketId + "/unassign", tokenFor(adminId, "ADMIN"), {
      method: "PATCH",
    });
    assert.equal(response.status, 200);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.assignedAgentId, undefined);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.deepEqual(update?.$unset, { assignedAgentId: 1, assignedAt: 1 });
  assert.equal(activity?.action, "TICKET_ASSIGNED");
  assert.equal(activity?.tenantId, tenantId);
});


