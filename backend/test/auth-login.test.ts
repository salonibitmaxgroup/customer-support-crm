import assert from "node:assert/strict";
import { test } from "node:test";
import { createAccessToken, hashPassword, verifyAccessToken, verifySocketToken } from "@crm/auth";
import { TenantModel, UserModel } from "@crm/database";
import { createApp } from "../src/app.js";
import { silentLogger, TEST_JWT_SECRET, withServer } from "./helpers.js";

const app = createApp({ jwtSecret: TEST_JWT_SECRET, logger: silentLogger });

const tenantId = "64b7f0c2a1b3c4d5e6f78901";
const otherTenantId = "64b7f0c2a1b3c4d5e6f78904";
const adminId = "64b7f0c2a1b3c4d5e6f78902";

const objectId = (value: string) => ({ toString: () => value });

const tenantDoc = (status = "ACTIVE") => ({
  _id: objectId(tenantId),
  name: "Demo Company",
  slug: "demo-company",
  status,
});

const userDoc = (passwordHash: string, overrides: Record<string, unknown> = {}) => ({
  _id: objectId(adminId),
  name: "Demo Admin",
  email: "admin@demo.com",
  passwordHash,
  role: "ADMIN",
  status: "ACTIVE",
  tenantId: objectId(tenantId),
  ...overrides,
});

// Mimics the .select("+passwordHash") chain used by the login handler.
const selectable = (doc: unknown) => ({ select: async () => doc });

interface LoginResponse {
  accessToken?: unknown;
  refreshToken?: unknown;
  user?: Record<string, unknown>;
  error?: { code?: string; message?: string };
}

const postLogin = (baseUrl: string, body: Record<string, unknown>): Promise<Response> =>
  fetch(baseUrl + "/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const credentials = {
  email: "admin@demo.com",
  password: "CrmDemo#2026",
  tenantSlug: "demo-company",
};

test("a tenant admin can log in and receives tokens without the password hash", async (t) => {
  const passwordHash = await hashPassword(credentials.password);
  let tenantFilter: Record<string, unknown> | undefined;
  t.mock.method(TenantModel, "findOne", async (filter: Record<string, unknown>) => {
    tenantFilter = filter;
    return tenantDoc();
  });
  let userFilter: Record<string, unknown> | undefined;
  t.mock.method(UserModel, "findOne", (filter: Record<string, unknown>) => {
    userFilter = filter;
    return selectable(userDoc(passwordHash));
  });

  await withServer(app, async (baseUrl) => {
    const response = await postLogin(baseUrl, credentials);
    assert.equal(response.status, 200);
    const body = (await response.json()) as LoginResponse;
    assert.equal(typeof body.accessToken, "string");
    assert.equal(typeof body.refreshToken, "string");
    assert.equal(body.user?.id, adminId);
    assert.equal(body.user?.email, "admin@demo.com");
    assert.equal(body.user?.role, "ADMIN");
    assert.equal(body.user?.tenantId, tenantId);
    assert.equal("passwordHash" in (body.user ?? {}), false);
    assert.equal(JSON.stringify(body).includes(passwordHash), false);
  });

  assert.deepEqual(tenantFilter, { slug: "demo-company" });
  assert.equal(userFilter?.email, "admin@demo.com");
  assert.equal((userFilter?.tenantId as { toString(): string }).toString(), tenantId);
});

test("a wrong password is rejected with the generic error", async (t) => {
  const passwordHash = await hashPassword("SomeOtherPassword#1");
  t.mock.method(TenantModel, "findOne", async () => tenantDoc());
  t.mock.method(UserModel, "findOne", () => selectable(userDoc(passwordHash)));

  await withServer(app, async (baseUrl) => {
    const response = await postLogin(baseUrl, credentials);
    assert.equal(response.status, 401);
    const body = (await response.json()) as LoginResponse;
    assert.equal(body.error?.code, "INVALID_CREDENTIALS");
    assert.equal(body.error?.message, "Invalid email, password or company");
    assert.equal(JSON.stringify(body).includes(credentials.password), false);
  });
});

test("an unknown tenant is rejected before any user lookup", async (t) => {
  t.mock.method(TenantModel, "findOne", async () => null);
  let userLookups = 0;
  t.mock.method(UserModel, "findOne", () => {
    userLookups += 1;
    return selectable(null);
  });

  await withServer(app, async (baseUrl) => {
    const response = await postLogin(baseUrl, credentials);
    assert.equal(response.status, 401);
    const body = (await response.json()) as LoginResponse;
    assert.equal(body.error?.code, "INVALID_CREDENTIALS");
  });

  assert.equal(userLookups, 0);
});

test("a suspended tenant cannot log in", async (t) => {
  t.mock.method(TenantModel, "findOne", async () => tenantDoc("SUSPENDED"));
  let userLookups = 0;
  t.mock.method(UserModel, "findOne", () => {
    userLookups += 1;
    return selectable(null);
  });

  await withServer(app, async (baseUrl) => {
    const response = await postLogin(baseUrl, credentials);
    assert.equal(response.status, 401);
  });

  assert.equal(userLookups, 0);
});

test("a suspended user cannot log in", async (t) => {
  const passwordHash = await hashPassword(credentials.password);
  t.mock.method(TenantModel, "findOne", async () => tenantDoc());
  t.mock.method(UserModel, "findOne", () =>
    selectable(userDoc(passwordHash, { status: "SUSPENDED" })),
  );

  await withServer(app, async (baseUrl) => {
    const response = await postLogin(baseUrl, credentials);
    assert.equal(response.status, 401);
  });
});

test("a client-supplied tenantId never overrides the tenant resolved from the slug", async (t) => {
  const passwordHash = await hashPassword(credentials.password);
  let userFilter: Record<string, unknown> | undefined;
  t.mock.method(TenantModel, "findOne", async () => tenantDoc());
  t.mock.method(UserModel, "findOne", (filter: Record<string, unknown>) => {
    userFilter = filter;
    return selectable(userDoc(passwordHash));
  });

  await withServer(app, async (baseUrl) => {
    const response = await postLogin(baseUrl, { ...credentials, tenantId: otherTenantId });
    assert.equal(response.status, 200);
  });

  assert.equal((userFilter?.tenantId as { toString(): string }).toString(), tenantId);
});

test("a tenant user cannot log in without a tenantSlug", async (t) => {
  let userFilter: Record<string, unknown> | undefined;
  t.mock.method(TenantModel, "findOne", async () => {
    throw new Error("tenant lookup must not run without a slug");
  });
  t.mock.method(UserModel, "findOne", (filter: Record<string, unknown>) => {
    userFilter = filter;
    return selectable(null);
  });

  await withServer(app, async (baseUrl) => {
    const response = await postLogin(baseUrl, {
      email: credentials.email,
      password: credentials.password,
    });
    assert.equal(response.status, 401);
  });

  assert.equal(userFilter?.role, "SUPER_ADMIN");
  assert.deepEqual(userFilter?.tenantId, { $exists: false });
});

test("the socket token endpoint mints a short-lived socket-only credential", async (t) => {
  t.mock.method(UserModel, "findById", async () => userDoc("unused"));
  t.mock.method(TenantModel, "findById", async () => tenantDoc());
  const accessToken = await createAccessToken(
    { userId: adminId, role: "ADMIN", tenantId },
    TEST_JWT_SECRET,
  );

  await withServer(app, async (baseUrl) => {
    const response = await fetch(baseUrl + "/api/auth/socket-token", {
      method: "POST",
      headers: { authorization: "Bearer " + accessToken },
    });
    assert.equal(response.status, 200);
    const body = (await response.json()) as { token?: unknown; expiresIn?: unknown };
    assert.equal(typeof body.token, "string");
    assert.equal(body.expiresIn, 60);

    const claims = await verifySocketToken(body.token as string, TEST_JWT_SECRET);
    assert.equal(claims.userId, adminId);
    assert.equal(claims.role, "ADMIN");
    assert.equal(claims.tenantId, tenantId);

    // A socket credential must never be usable against the HTTP API.
    await assert.rejects(() => verifyAccessToken(body.token as string, TEST_JWT_SECRET));
  });
});

test("the socket token endpoint requires an authenticated session", async () => {
  await withServer(app, async (baseUrl) => {
    const response = await fetch(baseUrl + "/api/auth/socket-token", { method: "POST" });
    assert.equal(response.status, 401);
  });
});
