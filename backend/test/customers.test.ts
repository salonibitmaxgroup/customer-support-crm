import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createAccessToken } from "@crm/auth";
import { ActivityModel, TenantModel, UserModel } from "@crm/database";
import { createApp } from "../src/app.js";
import { silentLogger, TEST_JWT_SECRET, withServer } from "./helpers.js";

const app = createApp({ jwtSecret: TEST_JWT_SECRET, logger: silentLogger });

const tenantId = "64b7f0c2a1b3c4d5e6f78901";
const otherTenantId = "64b7f0c2a1b3c4d5e6f78904";
const adminId = "64b7f0c2a1b3c4d5e6f78902";
const agentId = "64b7f0c2a1b3c4d5e6f78903";
const customerId = "64b7f0c2a1b3c4d5e6f78905";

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

const customerDoc = (overrides: Record<string, unknown> = {}) => ({
  _id: objectId(customerId),
  tenantId: objectId(tenantId),
  name: "Demo Customer",
  email: "customer@example.com",
  role: "CUSTOMER",
  status: "ACTIVE",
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
  // Audit entries are written after each change; tests do not need a database.
  t.mock.method(ActivityModel, "create", async (data: Record<string, unknown>) => data);
  if (role !== "SUPER_ADMIN") {
    t.mock.method(TenantModel, "findById", async () => tenantDoc(tenant as string));
  }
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

// ---------------------------------------------------------------- POST /customers

test("POST /api/customers creates a customer in the admin tenant", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(UserModel, "findOne", async () => null);
  let created: Record<string, unknown> | undefined;
  t.mock.method(UserModel, "create", async (data: Record<string, unknown>) => {
    created = data;
    return customerDoc({ name: data.name, email: data.email });
  });

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/customers", tokenFor(adminId, "ADMIN"), {
      method: "POST",
      body: JSON.stringify({
        name: " Demo Customer ",
        email: "Customer@Example.com",
        password: "Str0ngPass#1",
      }),
    });
    assert.equal(response.status, 201);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.id, customerId);
    assert.equal(body.tenantId, tenantId);
    assert.equal(body.name, "Demo Customer");
    assert.equal(body.email, "customer@example.com");
    assert.equal(body.status, "ACTIVE");
    assert.equal("passwordHash" in body, false);
  });

  assert.equal(created?.role, "CUSTOMER");
  assert.equal(created?.tenantId, tenantId);
  assert.equal(created?.status, "ACTIVE");
  assert.equal(created?.email, "customer@example.com");
  assert.equal(typeof created?.passwordHash, "string");
  assert.notEqual(created?.passwordHash, "Str0ngPass#1");
});

test("POST /api/customers rejects a duplicate email in the tenant", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(UserModel, "findOne", async () => customerDoc());
  t.mock.method(UserModel, "create", neverCalled("create"));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/customers", tokenFor(adminId, "ADMIN"), {
      method: "POST",
      body: JSON.stringify({
        name: "Demo Customer",
        email: "customer@example.com",
        password: "Str0ngPass#1",
      }),
    });
    assert.equal(response.status, 409);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "EMAIL_IN_USE");
  });
});

test("POST /api/customers validates the body and never accepts role or tenantId", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(UserModel, "create", neverCalled("create"));

  await withServer(app, async (baseUrl) => {
    const invalidBodies = [
      { email: "a@b.co", password: "Str0ngPass#1" },
      { name: "X", email: "not-an-email", password: "Str0ngPass#1" },
      { name: "X", email: "a@b.co", password: "short" },
      { name: "X", email: "a@b.co", password: "Str0ngPass#1", role: "ADMIN" },
      { name: "X", email: "a@b.co", password: "Str0ngPass#1", tenantId: otherTenantId },
    ];
    for (const body of invalidBodies) {
      const response = await request(baseUrl, "/api/customers", tokenFor(adminId, "ADMIN"), {
        method: "POST",
        body: JSON.stringify(body),
      });
      assert.equal(response.status, 400, JSON.stringify(body));
    }
  });
});

// ----------------------------------------------------------------- GET /customers

test("GET /api/customers lists only tenant customers with pagination, search and status", async (t) => {
  mockActor(t, adminId, "ADMIN");
  let filter: Record<string, unknown> | undefined;
  const calls: Record<string, unknown> = {};
  t.mock.method(UserModel, "find", (value: Record<string, unknown>) => {
    filter = value;
    return chain([customerDoc()], (method, callValue) => {
      calls[method] = callValue;
    });
  });
  t.mock.method(UserModel, "countDocuments", async () => 6);

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/customers?page=2&limit=5&status=ACTIVE&search=ali.*",
      tokenFor(adminId, "ADMIN"),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.page, 2);
    assert.equal(body.limit, 5);
    assert.equal(body.total, 6);
    assert.equal(body.totalPages, 2);
    assert.equal((body.items as Array<Record<string, unknown>>)[0].id, customerId);
    assert.equal(JSON.stringify(body).includes("passwordHash"), false);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal(filter?.role, "CUSTOMER");
  assert.equal(filter?.status, "ACTIVE");
  const or = filter?.$or as Array<Record<string, RegExp>>;
  assert.equal(or[0].name.source, "ali\\.\\*");
  assert.equal(or[1].email.source, "ali\\.\\*");
  assert.deepEqual(calls.sort, { createdAt: -1 });
  assert.equal(calls.skip, 5);
  assert.equal(calls.limit, 5);
});

// --------------------------------------------------------------- GET /customers/:id

test("GET /api/customers/:id returns a tenant customer and hides others", async (t) => {
  mockActor(t, adminId, "ADMIN");
  let current: unknown = customerDoc();
  let filter: Record<string, unknown> | undefined;
  t.mock.method(UserModel, "findOne", (value: Record<string, unknown>) => {
    filter = value;
    return Promise.resolve(current);
  });

  await withServer(app, async (baseUrl) => {
    const url = "/api/customers/" + customerId;
    let response = await request(baseUrl, url, tokenFor(adminId, "ADMIN"));
    assert.equal(response.status, 200);

    // A customer from another tenant cannot match the tenant-scoped query.
    current = null;
    response = await request(baseUrl, url, tokenFor(adminId, "ADMIN"));
    assert.equal(response.status, 404);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal(filter?.role, "CUSTOMER");
});

test("GET /api/customers/:id rejects a malformed id", async (t) => {
  mockActor(t, adminId, "ADMIN");

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/customers/not-an-id", tokenFor(adminId, "ADMIN"));
    assert.equal(response.status, 400);
  });
});

// ------------------------------------------------------------- PATCH /customers/:id

test("PATCH /api/customers/:id updates name and status", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(UserModel, "findOne", async () => customerDoc());
  let filter: Record<string, unknown> | undefined;
  let update: Record<string, unknown> | undefined;
  t.mock.method(
    UserModel,
    "findOneAndUpdate",
    async (f: Record<string, unknown>, u: Record<string, unknown>) => {
      filter = f;
      update = u;
      return customerDoc({ name: "Renamed", status: "SUSPENDED" });
    },
  );

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/customers/" + customerId,
      tokenFor(adminId, "ADMIN"),
      { method: "PATCH", body: JSON.stringify({ name: "Renamed", status: "SUSPENDED" }) },
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.name, "Renamed");
    assert.equal(body.status, "SUSPENDED");
    assert.equal("passwordHash" in body, false);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal(filter?.role, "CUSTOMER");
  assert.equal((update?.$set as Record<string, unknown>).name, "Renamed");
  assert.equal((update?.$set as Record<string, unknown>).status, "SUSPENDED");
});

test("PATCH /api/customers/:id rejects role and tenantId changes", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(UserModel, "findOneAndUpdate", neverCalled("findOneAndUpdate"));

  await withServer(app, async (baseUrl) => {
    for (const body of [{ role: "ADMIN" }, { tenantId: otherTenantId }]) {
      const response = await request(
        baseUrl,
        "/api/customers/" + customerId,
        tokenFor(adminId, "ADMIN"),
        { method: "PATCH", body: JSON.stringify(body) },
      );
      assert.equal(response.status, 400, JSON.stringify(body));
    }
  });
});

test("PATCH /api/customers/:id rejects an email used by another user", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(UserModel, "findOne", async () => customerDoc());
  t.mock.method(UserModel, "findOneAndUpdate", neverCalled("findOneAndUpdate"));

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/customers/" + customerId,
      tokenFor(adminId, "ADMIN"),
      { method: "PATCH", body: JSON.stringify({ email: "taken@example.com" }) },
    );
    assert.equal(response.status, 409);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "EMAIL_IN_USE");
  });
});

// ------------------------------------------------------------ DELETE /customers/:id

test("DELETE /api/customers/:id soft-deactivates the customer", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(UserModel, "findOne", async () => customerDoc());
  let filter: Record<string, unknown> | undefined;
  let update: Record<string, unknown> | undefined;
  t.mock.method(
    UserModel,
    "findOneAndUpdate",
    async (f: Record<string, unknown>, u: Record<string, unknown>) => {
      filter = f;
      update = u;
      return customerDoc({ status: "SUSPENDED" });
    },
  );

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/customers/" + customerId,
      tokenFor(adminId, "ADMIN"),
      { method: "DELETE" },
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.status, "SUSPENDED");
    assert.equal("passwordHash" in body, false);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal((update?.$set as Record<string, unknown>).status, "SUSPENDED");
});

test("DELETE /api/customers/:id hides a customer from another tenant", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(UserModel, "findOne", async () => null);
  t.mock.method(UserModel, "findOneAndUpdate", async () => null);

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/customers/" + customerId,
      tokenFor(adminId, "ADMIN"),
      { method: "DELETE" },
    );
    assert.equal(response.status, 404);
  });
});

// ------------------------------------------------------------------ Authorization

test("customer endpoints require an access token", async () => {
  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/customers", null);
    assert.equal(response.status, 401);
  });
});

test("an agent cannot manage customers", async (t) => {
  mockActor(t, agentId, "AGENT");
  t.mock.method(UserModel, "find", neverCalled("find"));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/customers", tokenFor(agentId, "AGENT"));
    assert.equal(response.status, 403);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "FORBIDDEN");
  });
});

test("a super admin without a tenant cannot manage customers", async (t) => {
  mockActor(t, adminId, "SUPER_ADMIN", undefined);

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, "/api/customers", tokenFor(adminId, "SUPER_ADMIN"));
    assert.equal(response.status, 403);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "FORBIDDEN");
  });
});


