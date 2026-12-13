import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createAccessToken, hashPassword } from "@crm/auth";
import { PlatformAuditModel, TenantModel, TicketModel, UserModel } from "@crm/database";
import { createApp } from "../src/app.js";
import { bootstrapSuperAdmin } from "../src/services/super-admin-bootstrap.service.js";
import { silentLogger, TEST_JWT_SECRET, withServer } from "./helpers.js";

const app = createApp({ jwtSecret: TEST_JWT_SECRET, logger: silentLogger });

const superAdminId = "64b7f0c2a1b3c4d5e6f78900";
const tenantId = "64b7f0c2a1b3c4d5e6f78901";
const adminId = "64b7f0c2a1b3c4d5e6f78902";
const unknownTenantId = "64b7f0c2a1b3c4d5e6f78909";

type Role = "ADMIN" | "AGENT" | "CUSTOMER" | "SUPER_ADMIN";

const objectId = (value: string) => ({ toString: () => value });

const userDoc = (id: string, role: Role, tenant?: string) => ({
  _id: objectId(id),
  name: "Test User",
  email: role.toLowerCase() + "@example.com",
  role,
  status: "ACTIVE",
  tenantId: tenant === undefined ? undefined : objectId(tenant),
  createdAt: new Date("2026-12-01T10:00:00.000Z"),
  updatedAt: new Date("2026-12-01T10:00:00.000Z"),
});

const tenantDoc = (overrides: Record<string, unknown> = {}) => ({
  _id: objectId(tenantId),
  name: "Acme",
  slug: "acme",
  status: "ACTIVE",
  createdAt: new Date("2026-12-01T10:00:00.000Z"),
  updatedAt: new Date("2026-12-01T10:00:00.000Z"),
  ...overrides,
});

const adminDoc = (overrides: Record<string, unknown> = {}) => ({
  _id: objectId(adminId),
  name: "Company Admin",
  email: "admin@acme.com",
  role: "ADMIN",
  status: "ACTIVE",
  tenantId: objectId(tenantId),
  createdAt: new Date("2026-12-01T10:00:00.000Z"),
  updatedAt: new Date("2026-12-01T10:00:00.000Z"),
  ...overrides,
});

const tokenFor = (userId: string, role: Role, tenant?: string) =>
  createAccessToken(
    role === "SUPER_ADMIN" ? { userId, role } : { userId, role, tenantId: tenant as string },
    TEST_JWT_SECRET,
  );

const mockActor = (t: TestContext, id: string, role: Role, tenant?: string) => {
  const effectiveTenant = role === "SUPER_ADMIN" ? undefined : tenant;
  t.mock.method(UserModel, "findById", async () => userDoc(id, role, effectiveTenant));
  if (role !== "SUPER_ADMIN") {
    t.mock.method(TenantModel, "findById", async () => tenantDoc());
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

const chain = (rows: unknown[]) => {
  const result = {
    sort: () => result,
    skip: () => result,
    limit: () => result,
    select: () => result,
    then: (resolve: (value: unknown[]) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(rows).then(resolve, reject),
  };
  return result;
};

const neverCalled = (name: string) => async () => {
  throw new Error(name + " must not be called");
};

const selectable = (doc: unknown) => ({ select: async () => doc });

// ------------------------------------------------------------------ Auth

test("a Super Admin can log in without a tenant slug", async (t) => {
  const passwordHash = await hashPassword("Platform#2026");
  let userFilter: Record<string, unknown> | undefined;
  t.mock.method(TenantModel, "findOne", neverCalled("tenant lookup"));
  t.mock.method(UserModel, "findOne", (filter: Record<string, unknown>) => {
    userFilter = filter;
    return selectable({
      _id: objectId(superAdminId),
      name: "Platform Owner",
      email: "owner@example.com",
      passwordHash,
      role: "SUPER_ADMIN",
      status: "ACTIVE",
    });
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@example.com", password: "Platform#2026" }),
    });
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      accessToken?: unknown;
      user?: Record<string, unknown>;
    };
    assert.equal(typeof body.accessToken, "string");
    assert.equal(body.user?.role, "SUPER_ADMIN");
    assert.equal("tenantId" in (body.user ?? {}), false);
    assert.equal(JSON.stringify(body).includes(passwordHash), false);
  });

  assert.equal(userFilter?.role, "SUPER_ADMIN");
  assert.deepEqual(userFilter?.tenantId, { $exists: false });
});

// ------------------------------------------------------- Authorization

test("a company admin cannot use the platform API", async (t) => {
  mockActor(t, adminId, "ADMIN", tenantId);
  t.mock.method(TenantModel, "create", neverCalled("tenant create"));

  await withServer(app, async (baseUrl) => {
    const stats = await request(baseUrl, "/api/platform/stats", tokenFor(adminId, "ADMIN", tenantId));
    assert.equal(stats.status, 403);
    const body = (await stats.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "FORBIDDEN");

    const create = await request(baseUrl, "/api/platform/tenants", tokenFor(adminId, "ADMIN", tenantId), {
      method: "POST",
      body: JSON.stringify({ name: "Rogue Co", slug: "rogue-co" }),
    });
    assert.equal(create.status, 403);
  });
});

// ------------------------------------------------------------ Dashboard

test("the platform dashboard returns database counts", async (t) => {
  mockActor(t, superAdminId, "SUPER_ADMIN");

  t.mock.method(TenantModel, "countDocuments", async (filter?: Record<string, unknown>) => {
    if (!filter) return 3;
    return filter.status === "ACTIVE" ? 2 : 1;
  });
  t.mock.method(UserModel, "countDocuments", async (filter?: Record<string, unknown>) => {
    if (!filter) return 10;
    if (filter.role === "ADMIN") return 2;
    if (filter.role === "AGENT") return 3;
    if (filter.role === "CUSTOMER") return 4;
    return 1;
  });
  t.mock.method(TicketModel, "countDocuments", async (filter?: Record<string, unknown>) => {
    if (!filter) return 12;
    if (filter.status === "RESOLVED") return 4;
    return 5;
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/platform/stats", tokenFor(superAdminId, "SUPER_ADMIN"));
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      companies: { total: number; active: number; suspended: number };
      users: { total: number; administrators: number; agents: number; customers: number };
      tickets: { total: number; open: number; resolved: number };
    };
    assert.deepEqual(body.companies, { total: 3, active: 2, suspended: 1 });
    assert.equal(body.users.total, 10);
    assert.equal(body.users.administrators, 2);
    assert.equal(body.users.agents, 3);
    assert.equal(body.users.customers, 4);
    assert.deepEqual(body.tickets, { total: 12, open: 5, resolved: 4 });
  });
});

// ------------------------------------------------------------ Companies

test("POST /api/platform/tenants creates a company and its first admin", async (t) => {
  mockActor(t, superAdminId, "SUPER_ADMIN");
  t.mock.method(TenantModel, "findOne", async () => null);
  t.mock.method(TenantModel, "create", async (data: Record<string, unknown>) =>
    tenantDoc({ name: data.name, slug: data.slug }),
  );
  t.mock.method(UserModel, "findOne", async () => null);
  let createdAdmin: Record<string, unknown> | undefined;
  t.mock.method(UserModel, "create", async (data: Record<string, unknown>) => {
    createdAdmin = data;
    return adminDoc({ name: data.name, email: data.email, role: data.role });
  });
  const auditActions: string[] = [];
  t.mock.method(PlatformAuditModel, "create", async (data: Record<string, unknown>) => {
    auditActions.push(String(data.action));
    return data;
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/platform/tenants", tokenFor(superAdminId, "SUPER_ADMIN"), {
      method: "POST",
      body: JSON.stringify({
        name: "Acme",
        slug: "acme",
        admin: { name: "Company Admin", email: "admin@acme.com", password: "Str0ngPass#1" },
      }),
    });
    assert.equal(response.status, 201);
    const body = (await response.json()) as { slug?: string };
    assert.equal(body.slug, "acme");
  });

  assert.equal(createdAdmin?.role, "ADMIN");
  assert.equal((createdAdmin?.tenantId as { toString(): string }).toString(), tenantId);
  assert.notEqual(createdAdmin?.passwordHash, "Str0ngPass#1");
  assert.deepEqual(auditActions, ["COMPANY_ADMIN_CREATED", "COMPANY_CREATED"]);
});

test("POST /api/platform/tenants rejects a duplicate slug", async (t) => {
  mockActor(t, superAdminId, "SUPER_ADMIN");
  t.mock.method(TenantModel, "findOne", async () => tenantDoc());
  t.mock.method(TenantModel, "create", neverCalled("tenant create"));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/platform/tenants", tokenFor(superAdminId, "SUPER_ADMIN"), {
      method: "POST",
      body: JSON.stringify({ name: "Acme", slug: "acme" }),
    });
    assert.equal(response.status, 409);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "SLUG_IN_USE");
  });
});

test("suspending and reactivating a company keeps its data", async (t) => {
  mockActor(t, superAdminId, "SUPER_ADMIN");
  let currentStatus = "ACTIVE";
  t.mock.method(TenantModel, "findById", async () => tenantDoc({ status: currentStatus }));
  let nextStatus = "SUSPENDED";
  t.mock.method(TenantModel, "findByIdAndUpdate", async () => {
    currentStatus = nextStatus;
    return tenantDoc({ status: nextStatus });
  });
  const auditActions: string[] = [];
  t.mock.method(PlatformAuditModel, "create", async (data: Record<string, unknown>) => {
    auditActions.push(String(data.action));
    return data;
  });
  let deletes = 0;
  t.mock.method(TenantModel, "deleteOne", async () => {
    deletes += 1;
    return { deletedCount: 1 };
  });

  await withServer(app, async (baseUrl) => {
    const suspended = await request(
      baseUrl,
      `/api/platform/tenants/${tenantId}/suspend`,
      tokenFor(superAdminId, "SUPER_ADMIN"),
      { method: "POST" },
    );
    assert.equal(suspended.status, 200);
    assert.equal(((await suspended.json()) as { status?: string }).status, "SUSPENDED");

    nextStatus = "ACTIVE";
    const reactivated = await request(
      baseUrl,
      `/api/platform/tenants/${tenantId}/reactivate`,
      tokenFor(superAdminId, "SUPER_ADMIN"),
      { method: "POST" },
    );
    assert.equal(reactivated.status, 200);
    assert.equal(((await reactivated.json()) as { status?: string }).status, "ACTIVE");
  });

  assert.deepEqual(auditActions, ["COMPANY_SUSPENDED", "COMPANY_REACTIVATED"]);
  assert.equal(deletes, 0);
});

// ------------------------------------------------------- Administrators

test("POST /api/platform/administrators creates an admin in the selected company", async (t) => {
  mockActor(t, superAdminId, "SUPER_ADMIN");
  t.mock.method(TenantModel, "findById", async () => tenantDoc());
  t.mock.method(UserModel, "findOne", async () => null);
  let created: Record<string, unknown> | undefined;
  t.mock.method(UserModel, "create", async (data: Record<string, unknown>) => {
    created = data;
    return adminDoc({ name: data.name, email: data.email, role: data.role, tenantId: data.tenantId });
  });
  t.mock.method(PlatformAuditModel, "create", async (data: Record<string, unknown>) => data);

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/platform/administrators",
      tokenFor(superAdminId, "SUPER_ADMIN"),
      {
        method: "POST",
        body: JSON.stringify({
          tenantId,
          name: "Company Admin",
          email: "admin@acme.com",
          password: "Str0ngPass#1",
        }),
      },
    );
    assert.equal(response.status, 201);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.tenantId, tenantId);
    assert.equal("passwordHash" in body, false);
    assert.equal(JSON.stringify(body).includes("passwordHash"), false);
  });

  assert.equal(created?.role, "ADMIN");
  assert.equal((created?.tenantId as { toString(): string }).toString(), tenantId);
  assert.equal(JSON.stringify(created).includes("Str0ngPass#1"), false);
});

test("POST /api/platform/administrators rejects a duplicate email", async (t) => {
  mockActor(t, superAdminId, "SUPER_ADMIN");
  t.mock.method(TenantModel, "findById", async () => tenantDoc());
  t.mock.method(UserModel, "findOne", async () => adminDoc());
  t.mock.method(UserModel, "create", neverCalled("user create"));

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/platform/administrators",
      tokenFor(superAdminId, "SUPER_ADMIN"),
      {
        method: "POST",
        body: JSON.stringify({
          tenantId,
          name: "Company Admin",
          email: "admin@acme.com",
          password: "Str0ngPass#1",
        }),
      },
    );
    assert.equal(response.status, 409);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "EMAIL_IN_USE");
  });
});

test("administrator creation rejects an unknown company", async (t) => {
  mockActor(t, superAdminId, "SUPER_ADMIN");
  t.mock.method(TenantModel, "findById", async () => null);
  t.mock.method(UserModel, "create", neverCalled("user create"));

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/platform/administrators",
      tokenFor(superAdminId, "SUPER_ADMIN"),
      {
        method: "POST",
        body: JSON.stringify({
          tenantId: unknownTenantId,
          name: "Company Admin",
          email: "admin@acme.com",
          password: "Str0ngPass#1",
        }),
      },
    );
    assert.equal(response.status, 404);
  });
});

test("a Super Admin account can never be edited as a company administrator", async (t) => {
  mockActor(t, superAdminId, "SUPER_ADMIN");
  let filter: Record<string, unknown> | undefined;
  t.mock.method(UserModel, "findOne", async (value: Record<string, unknown>) => {
    filter = value;
    return null;
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      `/api/platform/administrators/${superAdminId}`,
      tokenFor(superAdminId, "SUPER_ADMIN"),
      { method: "PATCH", body: JSON.stringify({ status: "SUSPENDED" }) },
    );
    assert.equal(response.status, 404);
  });

  assert.equal(filter?.role, "ADMIN");
});

// ------------------------------------------------- Legacy record shapes

test("the platform user list tolerates legacy tenant ids and missing timestamps", async (t) => {
  mockActor(t, superAdminId, "SUPER_ADMIN");
  const legacyUserId = "64b7f0c2a1b3c4d5e6f78903";
  const createdAt = new Date("2026-12-01T10:00:00.000Z");
  let tenantFilter: Record<string, unknown> | undefined;

  t.mock.method(UserModel, "countDocuments", async () => 1);
  t.mock.method(UserModel, "find", () =>
    chain([
      adminDoc({
        _id: { toString: () => legacyUserId, getTimestamp: () => createdAt },
        tenantId: { $oid: tenantId },
        createdAt: undefined,
        updatedAt: undefined,
      }),
    ]),
  );
  t.mock.method(TenantModel, "find", (filter: Record<string, unknown>) => {
    tenantFilter = filter;
    return chain([tenantDoc()]);
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/platform/users?page=1&limit=20",
      tokenFor(superAdminId, "SUPER_ADMIN"),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as { items: Array<Record<string, unknown>> };
    assert.equal(body.items[0]?.tenantId, tenantId);
    assert.equal(body.items[0]?.tenantName, "Acme");
    assert.equal(body.items[0]?.createdAt, createdAt.toISOString());
  });

  assert.deepEqual(tenantFilter?._id, { $in: [tenantId] });
});

test("the platform administrator list tolerates legacy tenant ids", async (t) => {
  mockActor(t, superAdminId, "SUPER_ADMIN");

  t.mock.method(UserModel, "countDocuments", async () => 1);
  t.mock.method(UserModel, "find", () =>
    chain([adminDoc({ tenantId: { $oid: tenantId }, createdAt: undefined, updatedAt: undefined })]),
  );
  t.mock.method(TenantModel, "find", () => chain([tenantDoc()]));

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/platform/administrators?page=1&limit=20",
      tokenFor(superAdminId, "SUPER_ADMIN"),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as { items: Array<Record<string, unknown>> };
    assert.equal(body.items[0]?.tenantId, tenantId);
    assert.equal(body.items[0]?.tenantName, "Acme");
  });
});
// ----------------------------------------------------------- Bootstrap

test("bootstrap does nothing when a Super Admin already exists", async (t) => {
  t.mock.method(UserModel, "countDocuments", async () => 1);
  t.mock.method(UserModel, "create", neverCalled("user create"));

  const result = await bootstrapSuperAdmin({
    name: "Owner",
    email: "owner@example.com",
    password: "Platform#2026",
  });

  assert.equal(result.created, false);
});

test("bootstrap creates one Super Admin without a tenant", async (t) => {
  t.mock.method(UserModel, "countDocuments", async () => 0);
  t.mock.method(UserModel, "findOne", (filter: Record<string, unknown>) => {
    if (filter.email) return Promise.resolve(null);
    return { sort: async () => createdDoc };
  });
  let createdDoc: Record<string, unknown> | undefined;
  t.mock.method(UserModel, "create", async (data: Record<string, unknown>) => {
    createdDoc = {
      _id: objectId(superAdminId),
      email: data.email,
      role: data.role,
      status: data.status,
      tenantId: data.tenantId,
      createdAt: new Date(),
    };
    return createdDoc;
  });
  const audits: string[] = [];
  t.mock.method(PlatformAuditModel, "create", async (data: Record<string, unknown>) => {
    audits.push(String(data.action));
    return data;
  });

  const result = await bootstrapSuperAdmin({
    name: "Owner",
    email: "Owner@Example.com",
    password: "Platform#2026",
  });

  assert.equal(result.created, true);
  assert.equal(result.email, "owner@example.com");
  assert.equal(createdDoc?.role, "SUPER_ADMIN");
  assert.equal(createdDoc?.tenantId, undefined);
  assert.deepEqual(audits, ["SUPER_ADMIN_CREATED"]);
  assert.equal(JSON.stringify(result).includes("Platform#2026"), false);
});

test("bootstrap refuses an email that already belongs to another account", async (t) => {
  t.mock.method(UserModel, "countDocuments", async () => 0);
  t.mock.method(UserModel, "findOne", async () => userDoc(adminId, "ADMIN", tenantId));
  t.mock.method(UserModel, "create", neverCalled("user create"));

  await assert.rejects(() =>
    bootstrapSuperAdmin({
      name: "Owner",
      email: "admin@acme.com",
      password: "Platform#2026",
    }),
  );
});
test("a Super Admin with an invalid password is rejected", async (t) => {
  const passwordHash = await hashPassword("Platform#2026");
  t.mock.method(TenantModel, "findOne", neverCalled("tenant lookup"));
  t.mock.method(UserModel, "findOne", () =>
    selectable({
      _id: objectId(superAdminId),
      name: "Platform Owner",
      email: "owner@example.com",
      passwordHash,
      role: "SUPER_ADMIN",
      status: "ACTIVE",
    }),
  );

  await withServer(app, async (baseUrl) => {
    const response = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@example.com", password: "Wrong#Password1" }),
    });
    assert.equal(response.status, 401);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "INVALID_CREDENTIALS");
  });
});
