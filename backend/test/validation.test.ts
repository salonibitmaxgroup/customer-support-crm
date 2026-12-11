import assert from "node:assert/strict";
import { test } from "node:test";
import { loginSchema, refreshSchema } from "../src/lib/validation.js";

test("login normalizes email and tenant slug", () => {
  const result = loginSchema.safeParse({
    email: "  Ada@Example.COM ",
    password: "secret",
    tenantSlug: " Acme-Co ",
  });
  assert.equal(result.success, true);
  if (result.success) {
    assert.deepEqual(result.data, {
      email: "ada@example.com",
      password: "secret",
      tenantSlug: "acme-co",
    });
  }
});

test("login works without a tenantSlug for a super admin", () => {
  const result = loginSchema.safeParse({ email: "root@example.com", password: "secret" });
  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.data.tenantSlug, undefined);
  }
});

test("login requires a valid email and a password", () => {
  assert.equal(loginSchema.safeParse({}).success, false);
  assert.equal(loginSchema.safeParse({ email: "not-an-email", password: "secret" }).success, false);
  assert.equal(loginSchema.safeParse({ email: "ada@example.com", password: "" }).success, false);
});

test("login rejects a malformed tenant slug", () => {
  assert.equal(
    loginSchema.safeParse({
      email: "ada@example.com",
      password: "secret",
      tenantSlug: "Bad Slug!",
    }).success,
    false,
  );
});

test("refresh requires a token", () => {
  assert.equal(refreshSchema.safeParse({}).success, false);
  assert.equal(refreshSchema.safeParse({ refreshToken: "" }).success, false);
  assert.equal(refreshSchema.safeParse({ refreshToken: "abc" }).success, true);
});
