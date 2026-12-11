import assert from "node:assert/strict";
import { test } from "node:test";
import type { User } from "@crm/database";
import { buildLoginUserFilter } from "../src/services/auth.service.js";

const tenantId = {
  toString: () => "64b7f0c2a1b3c4d5e6f78901",
} as unknown as NonNullable<User["tenantId"]>;

test("tenant login is scoped to the resolved tenantId", () => {
  assert.deepEqual(buildLoginUserFilter("agent@example.com", tenantId), {
    email: "agent@example.com",
    tenantId,
  });
});

test("login without a tenantSlug only matches a platform super admin", () => {
  // The tenantId filter excludes every tenant user, so a tenant account can
  // never log in through the super admin branch.
  assert.deepEqual(buildLoginUserFilter("admin@example.com"), {
    email: "admin@example.com",
    role: "SUPER_ADMIN",
    tenantId: { $exists: false },
  });
});
