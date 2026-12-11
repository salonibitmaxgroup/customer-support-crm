import assert from "node:assert/strict";
import { test } from "node:test";
import { toSafeUser } from "../src/lib/serialize-user.js";

const id = "64b7f0c2a1b3c4d5e6f78902";
const tenantId = "64b7f0c2a1b3c4d5e6f78901";

test("safe user excludes passwordHash even when the document has it", () => {
  const document = {
    _id: { toString: () => id },
    name: "Ada",
    email: "ada@example.com",
    role: "AGENT" as const,
    tenantId: { toString: () => tenantId },
    passwordHash: "$2b$12$secret",
  };

  const safe = toSafeUser(document);

  assert.deepEqual(safe, {
    id,
    name: "Ada",
    email: "ada@example.com",
    role: "AGENT",
    tenantId,
  });
  assert.equal("passwordHash" in safe, false);
});

test("super admin safe user has no tenantId", () => {
  const safe = toSafeUser({
    _id: { toString: () => id },
    name: "Root",
    email: "root@example.com",
    role: "SUPER_ADMIN",
  });

  assert.deepEqual(safe, {
    id,
    name: "Root",
    email: "root@example.com",
    role: "SUPER_ADMIN",
  });
  assert.equal("tenantId" in safe, false);
});
