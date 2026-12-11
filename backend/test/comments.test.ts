import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createAccessToken } from "@crm/auth";
import { CommentModel, TenantModel, TicketModel, UserModel } from "@crm/database";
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
const commentId = "64b7f0c2a1b3c4d5e6f78908";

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

const commentDoc = (overrides: Record<string, unknown> = {}) => ({
  _id: objectId(commentId),
  tenantId: objectId(tenantId),
  ticketId: objectId(ticketId),
  authorId: objectId(customerId),
  body: "Thanks for the help",
  visibility: "PUBLIC",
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

const selectable = (doc: unknown) => ({ select: async () => doc });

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

const commentsPath = "/api/tickets/" + ticketId + "/comments";

// ---------------------------------------------------------------- POST comments

test("a customer can create a public comment on their own ticket", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  let created: Record<string, unknown> | undefined;
  t.mock.method(CommentModel, "create", async (data: Record<string, unknown>) => {
    created = data;
    return commentDoc(data);
  });
  t.mock.method(UserModel, "findOne", () =>
    selectable(userDoc(customerId, "CUSTOMER", tenantId, { passwordHash: "secret-hash" })),
  );

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, commentsPath, tokenFor(customerId, "CUSTOMER"), {
      method: "POST",
      body: JSON.stringify({ body: " Thanks for the help " }),
    });
    assert.equal(response.status, 201);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.body, "Thanks for the help");
    assert.equal(body.visibility, "PUBLIC");
    assert.equal((body.author as Record<string, unknown>).id, customerId);
    assert.equal((body.author as Record<string, unknown>).role, "CUSTOMER");
    assert.equal(JSON.stringify(body).includes("passwordHash"), false);
    assert.equal(JSON.stringify(body).includes("secret-hash"), false);
  });

  assert.equal(created?.authorId, customerId);
  assert.equal(created?.tenantId, tenantId);
  assert.equal(created?.visibility, "PUBLIC");
});

test("a customer cannot create an internal note", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  t.mock.method(CommentModel, "create", neverCalled("create"));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, commentsPath, tokenFor(customerId, "CUSTOMER"), {
      method: "POST",
      body: JSON.stringify({ body: "Private note", visibility: "INTERNAL" }),
    });
    assert.equal(response.status, 403);
  });
});

test("a customer cannot comment on another customer's ticket", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  t.mock.method(TicketModel, "findOne", async () =>
    ticketDoc({ customerId: objectId(otherCustomerId) }),
  );
  t.mock.method(CommentModel, "create", neverCalled("create"));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, commentsPath, tokenFor(customerId, "CUSTOMER"), {
      method: "POST",
      body: JSON.stringify({ body: "Hello" }),
    });
    assert.equal(response.status, 404);
  });
});

test("an authorized agent can create a public reply but not an internal note", async (t) => {
  mockActor(t, agentId, "AGENT");
  t.mock.method(TicketModel, "findOne", async () =>
    ticketDoc({ assignedAgentId: objectId(agentId) }),
  );
  const created: Array<Record<string, unknown>> = [];
  t.mock.method(CommentModel, "create", async (data: Record<string, unknown>) => {
    created.push(data);
    return commentDoc(data);
  });
  t.mock.method(UserModel, "findOne", () => selectable(userDoc(agentId, "AGENT")));

  await withServer(app, async (baseUrl) => {
    const token = tokenFor(agentId, "AGENT");
    let response = await request(baseUrl, commentsPath, token, {
      method: "POST",
      body: JSON.stringify({ body: "Looking into it" }),
    });
    assert.equal(response.status, 201);

    response = await request(baseUrl, commentsPath, token, {
      method: "POST",
      body: JSON.stringify({ body: "Customer is upset", visibility: "INTERNAL" }),
    });
    assert.equal(response.status, 403);
  });

  assert.equal(created.length, 1);
  assert.equal(created[0]?.visibility, "PUBLIC");
  assert.equal(created[0]?.authorId, agentId);
});

test("an agent cannot access an unassigned ticket", async (t) => {
  mockActor(t, agentId, "AGENT");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  t.mock.method(CommentModel, "create", neverCalled("create"));

  await withServer(app, async (baseUrl) => {
    const token = tokenFor(agentId, "AGENT");
    let response = await request(baseUrl, commentsPath, token);
    assert.equal(response.status, 404);

    response = await request(baseUrl, commentsPath, token, {
      method: "POST",
      body: JSON.stringify({ body: "Hello" }),
    });
    assert.equal(response.status, 404);
  });
});

test("an admin can create public and internal comments", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  const created: Array<Record<string, unknown>> = [];
  t.mock.method(CommentModel, "create", async (data: Record<string, unknown>) => {
    created.push(data);
    return commentDoc(data);
  });
  t.mock.method(UserModel, "findOne", () => selectable(userDoc(adminId, "ADMIN")));

  await withServer(app, async (baseUrl) => {
    const token = tokenFor(adminId, "ADMIN");
    let response = await request(baseUrl, commentsPath, token, {
      method: "POST",
      body: JSON.stringify({ body: "Public answer" }),
    });
    assert.equal(response.status, 201);

    response = await request(baseUrl, commentsPath, token, {
      method: "POST",
      body: JSON.stringify({ body: "Internal follow-up", visibility: "INTERNAL" }),
    });
    assert.equal(response.status, 201);
  });

  assert.equal(created[0]?.visibility, "PUBLIC");
  assert.equal(created[1]?.visibility, "INTERNAL");
});

test("client-supplied authorId and tenantId are rejected", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  t.mock.method(CommentModel, "create", neverCalled("create"));

  await withServer(app, async (baseUrl) => {
    for (const extra of [{ authorId: adminId }, { tenantId: otherTenantId }]) {
      const response = await request(baseUrl, commentsPath, tokenFor(customerId, "CUSTOMER"), {
        method: "POST",
        body: JSON.stringify({ body: "Hello", ...extra }),
      });
      assert.equal(response.status, 400, JSON.stringify(extra));
    }
  });
});

test("an empty comment body and an invalid visibility are rejected", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  t.mock.method(CommentModel, "create", neverCalled("create"));

  await withServer(app, async (baseUrl) => {
    const token = tokenFor(customerId, "CUSTOMER");
    let response = await request(baseUrl, commentsPath, token, {
      method: "POST",
      body: JSON.stringify({ body: "   " }),
    });
    assert.equal(response.status, 400);

    response = await request(baseUrl, commentsPath, token, {
      method: "POST",
      body: JSON.stringify({ body: "Hello", visibility: "SECRET" }),
    });
    assert.equal(response.status, 400);
  });
});

test("an invalid ticket id is rejected", async (t) => {
  mockActor(t, customerId, "CUSTOMER");

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      "/api/tickets/not-an-id/comments",
      tokenFor(customerId, "CUSTOMER"),
    );
    assert.equal(response.status, 400);
  });
});

// ----------------------------------------------------------------- GET comments

test("a customer only receives public comments", async (t) => {
  mockActor(t, customerId, "CUSTOMER");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  let filter: Record<string, unknown> | undefined;
  t.mock.method(CommentModel, "find", (value: Record<string, unknown>) => {
    filter = value;
    return chain([commentDoc()]);
  });
  t.mock.method(CommentModel, "countDocuments", async () => 1);
  t.mock.method(UserModel, "find", () => ({
    select: async () => [
      userDoc(customerId, "CUSTOMER", tenantId, { passwordHash: "secret-hash" }),
    ],
  }));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, commentsPath, tokenFor(customerId, "CUSTOMER"));
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.total, 1);
    const item = (body.items as Array<Record<string, unknown>>)[0];
    assert.equal((item.author as Record<string, unknown>).name, "Test CUSTOMER");
    assert.equal((item.author as Record<string, unknown>).role, "CUSTOMER");
    assert.equal(JSON.stringify(body).includes("passwordHash"), false);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal(filter?.ticketId, ticketId);
  assert.equal(filter?.visibility, "PUBLIC");
});

test("an admin receives internal and public comments, oldest first, paginated", async (t) => {
  mockActor(t, adminId, "ADMIN");
  t.mock.method(TicketModel, "findOne", async () => ticketDoc());
  let filter: Record<string, unknown> | undefined;
  const calls: Record<string, unknown> = {};
  t.mock.method(CommentModel, "find", (value: Record<string, unknown>) => {
    filter = value;
    return chain(
      [
        commentDoc(),
        commentDoc({ _id: objectId("64b7f0c2a1b3c4d5e6f78909"), visibility: "INTERNAL" }),
      ],
      (method, callValue) => {
        calls[method] = callValue;
      },
    );
  });
  t.mock.method(CommentModel, "countDocuments", async () => 12);
  t.mock.method(UserModel, "find", ({ _id }: { _id?: { $in: string[] } }) => ({
    select: async () =>
      (_id?.$in ?? []).map((id: string) =>
        userDoc(id as never, id === adminId ? "ADMIN" : "CUSTOMER"),
      ),
  }));

  await withServer(app, async (baseUrl) => {
    const response = await request(
      baseUrl,
      commentsPath + "?page=2&limit=5",
      tokenFor(adminId, "ADMIN"),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.page, 2);
    assert.equal(body.limit, 5);
    assert.equal(body.total, 12);
    assert.equal(body.totalPages, 3);
    const items = body.items as Array<Record<string, unknown>>;
    assert.equal(items[0].visibility, "PUBLIC");
    assert.equal(items[1].visibility, "INTERNAL");
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal(filter?.visibility, undefined);
  assert.deepEqual(calls.sort, { createdAt: 1 });
  assert.equal(calls.skip, 5);
  assert.equal(calls.limit, 5);
});

test("an agent only receives public comments", async (t) => {
  mockActor(t, agentId, "AGENT");
  t.mock.method(TicketModel, "findOne", async () =>
    ticketDoc({ assignedAgentId: objectId(agentId) }),
  );
  let filter: Record<string, unknown> | undefined;
  t.mock.method(CommentModel, "find", (value: Record<string, unknown>) => {
    filter = value;
    return chain([commentDoc()]);
  });
  t.mock.method(CommentModel, "countDocuments", async () => 1);
  t.mock.method(UserModel, "find", () => ({
    select: async () => [userDoc(agentId, "AGENT")],
  }));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, commentsPath, tokenFor(agentId, "AGENT"));
    assert.equal(response.status, 200);
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal(filter?.ticketId, ticketId);
  assert.equal(filter?.visibility, "PUBLIC");
});

test("cross-tenant ticket access is rejected without revealing existence", async (t) => {
  mockActor(t, adminId, "ADMIN");
  let filter: Record<string, unknown> | undefined;
  t.mock.method(TicketModel, "findOne", (value: Record<string, unknown>) => {
    filter = value;
    return Promise.resolve(null);
  });
  t.mock.method(CommentModel, "find", neverCalled("find"));

  await withServer(app, async (baseUrl) => {
    const response = await request(baseUrl, commentsPath, tokenFor(adminId, "ADMIN"));
    assert.equal(response.status, 404);
    const body = (await response.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "NOT_FOUND");
  });

  assert.equal(filter?.tenantId, tenantId);
  assert.equal(filter?._id, ticketId);
});
