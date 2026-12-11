import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveAuthContext, toTokenUser } from "../src/services/auth.service.js";

const userId = "64b7f0c2a1b3c4d5e6f78902";
const tenantId = "64b7f0c2a1b3c4d5e6f78901";
const otherTenantId = "64b7f0c2a1b3c4d5e6f78903";

const activeAgent = {
  id: userId,
  role: "AGENT" as const,
  status: "ACTIVE" as const,
  tenantId: { toString: () => tenantId },
};

const activeSuperAdmin = { id: userId, role: "SUPER_ADMIN" as const, status: "ACTIVE" as const };

test("tenant context is rebuilt from the database user and token claims", () => {
  const context = resolveAuthContext(activeAgent, {
    userId,
    role: "AGENT",
    tenantId,
  });
  assert.deepEqual(context, { userId, tenantId, role: "AGENT" });
});

test("a token for a different tenant is rejected", () => {
  const context = resolveAuthContext(activeAgent, {
    userId,
    role: "AGENT",
    tenantId: otherTenantId,
  });
  assert.equal(context, null);
});

test("a tenant token without a tenant is rejected", () => {
  const context = resolveAuthContext(activeAgent, { userId, role: "AGENT" });
  assert.equal(context, null);
});

test("a token with a different role is rejected", () => {
  const context = resolveAuthContext(activeAgent, {
    userId,
    role: "ADMIN",
    tenantId,
  });
  assert.equal(context, null);
});

test("a suspended user is rejected", () => {
  const context = resolveAuthContext(
    { ...activeAgent, status: "SUSPENDED" },
    { userId, role: "AGENT", tenantId },
  );
  assert.equal(context, null);
});

test("super admin cannot use a tenant context", () => {
  const context = resolveAuthContext(activeSuperAdmin, {
    userId,
    role: "SUPER_ADMIN",
    tenantId,
  });
  assert.equal(context, null);
});

test("super admin context never contains a tenantId", () => {
  const context = resolveAuthContext(activeSuperAdmin, { userId, role: "SUPER_ADMIN" });
  assert.deepEqual(context, { userId, role: "SUPER_ADMIN" });
  assert.equal(context !== null && "tenantId" in context, false);
});

test("toTokenUser keeps tenantId only for tenant roles", () => {
  assert.deepEqual(toTokenUser({ id: userId, role: "SUPER_ADMIN" }), {
    userId,
    role: "SUPER_ADMIN",
  });
  assert.deepEqual(
    toTokenUser({ id: userId, role: "ADMIN", tenantId: { toString: () => tenantId } }),
    { userId, role: "ADMIN", tenantId },
  );
});

test("toTokenUser rejects a tenant user without a tenant", () => {
  assert.throws(() => toTokenUser({ id: userId, role: "ADMIN" }));
});
