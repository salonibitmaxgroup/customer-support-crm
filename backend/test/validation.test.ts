import { loadEnv } from "@crm/config";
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

test("loadEnvironment reads a file without overwriting existing variables", async () => {
  const [{ mkdtempSync, writeFileSync, rmSync }, { tmpdir }, path, { loadEnvironment }] =
    await Promise.all([
      import("node:fs"),
      import("node:os"),
      import("node:path"),
      import("../src/lib/load-env.js"),
    ]);
  const dir = mkdtempSync(path.join(tmpdir(), "crm-config-"));
  const file = path.join(dir, "config-values");
  writeFileSync(file, "CRM_LOAD_ENV_A=from-file\nCRM_LOAD_ENV_B=from-file\n");
  process.env.CRM_LOAD_ENV_B = "from-shell";
  delete process.env.CRM_LOAD_ENV_A;
  try {
    loadEnvironment(file);
    assert.equal(process.env.CRM_LOAD_ENV_A, "from-file");
    assert.equal(process.env.CRM_LOAD_ENV_B, "from-shell");
  } finally {
    delete process.env.CRM_LOAD_ENV_A;
    delete process.env.CRM_LOAD_ENV_B;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("loadEnvironment ignores a missing file", async () => {
  const [{ tmpdir }, path, { loadEnvironment }] = await Promise.all([
    import("node:os"),
    import("node:path"),
    import("../src/lib/load-env.js"),
  ]);
  assert.doesNotThrow(() => loadEnvironment(path.join(tmpdir(), "crm-missing-config-file")));
});

const productionEnv = {
  NODE_ENV: "production",
  JWT_SECRET: "hardening-test-secret-0123456789abcdef",
  MONGODB_URI: "mongodb+srv://cluster.example.net/crm",
  REDIS_URL: "rediss://redis.example.net:6379",
  API_URL: "https://api.example.com",
  WEB_URL: "https://app.example.com",
  CORS_ORIGIN: "https://app.example.com",
  TRUST_PROXY: "1",
  EMAIL_ENCRYPTION_KEY: "0123456789abcdef",
  EMAIL_DIRECT_DELIVERY: "false",
};

test("production configuration accepts public URLs and managed services", () => {
  const env = loadEnv(productionEnv);
  assert.equal(env.NODE_ENV, "production");
  assert.equal(env.API_PORT, 4000);
});

test("production configuration rejects unsafe or local values", () => {
  assert.throws(() => loadEnv({ ...productionEnv, WEB_URL: "http://localhost:3000" }), /WEB_URL/);
  assert.throws(() => loadEnv({ ...productionEnv, MONGODB_URI: "mongodb://localhost:27017/crm" }), /MONGODB_URI/);
  assert.throws(() => loadEnv({ ...productionEnv, REDIS_URL: "redis://localhost:6379" }), /REDIS_URL/);
  assert.throws(() => loadEnv({ ...productionEnv, REDIS_URL: undefined, REDIS_HOST: "localhost" }), /REDIS_HOST/);
  assert.throws(() => loadEnv({ ...productionEnv, EMAIL_DIRECT_DELIVERY: "true" }), /EMAIL_DIRECT_DELIVERY/);
  assert.throws(() => loadEnv({ ...productionEnv, TRUST_PROXY: "true" }), /TRUST_PROXY/);
  assert.throws(() => loadEnv({ ...productionEnv, CORS_ORIGIN: undefined }), /CORS_ORIGIN/);
  assert.throws(() => loadEnv({ ...productionEnv, EMAIL_ENCRYPTION_KEY: undefined }), /EMAIL_ENCRYPTION_KEY/);
});

test("Render PORT is used when API_PORT is absent", () => {
  const env = loadEnv({ ...productionEnv, PORT: "10000", API_PORT: "" });
  assert.equal(env.API_PORT, 10000);
});

test("development still accepts localhost defaults", () => {
  const env = loadEnv({ NODE_ENV: "development", JWT_SECRET: "hardening-test-secret-0123456789abcdef" });
  assert.equal(env.API_PORT, 4000);
  assert.equal(env.WEB_URL, "http://localhost:3000");
});
const MONGO_TEST_SECRET = "hardening-test-secret-0123456789abcdef";
const productionMongoEnv = {
  NODE_ENV: "production",
  JWT_SECRET: MONGO_TEST_SECRET,
  MONGODB_URI: "mongodb+srv://cluster.example.net/crm",
  REDIS_URL: "rediss://redis.example.net:6379",
  API_URL: "https://api.example.com",
  WEB_URL: "https://app.example.com",
  CORS_ORIGIN: "https://app.example.com",
  TRUST_PROXY: "1",
  EMAIL_ENCRYPTION_KEY: "0123456789abcdef",
  EMAIL_DIRECT_DELIVERY: "false",
};

test("MongoDB multi-host connection strings are accepted", () => {
  const uri =
    "mongodb://user:pass@host1.example:27017,host2.example:27017,host3.example:27017/customer_support_crm?replicaSet=rs0&authSource=admin&tls=true";
  assert.doesNotThrow(() =>
    loadEnv({ NODE_ENV: "development", JWT_SECRET: MONGO_TEST_SECRET, MONGODB_URI: uri }),
  );
});

test("MongoDB SRV connection strings are accepted", () => {
  assert.doesNotThrow(() =>
    loadEnv({
      NODE_ENV: "development",
      JWT_SECRET: MONGO_TEST_SECRET,
      MONGODB_URI: "mongodb+srv://user:pass@cluster.example/customer_support_crm?retryWrites=true&w=majority",
    }),
  );
});

test("invalid MongoDB connection strings are rejected", () => {
  for (const uri of ["https://cluster.example/db", "mongodb://", "mongodb://host1:27017,host2:27017/db \"quoted\""]) {
    assert.throws(
      () => loadEnv({ NODE_ENV: "development", JWT_SECRET: MONGO_TEST_SECRET, MONGODB_URI: uri }),
      /MONGODB_URI/,
    );
  }
});

test("an empty host in a MongoDB multi-host URI is rejected", () => {
  assert.throws(
    () =>
      loadEnv({
        NODE_ENV: "development",
        JWT_SECRET: MONGO_TEST_SECRET,
        MONGODB_URI: "mongodb://user:pass@host1.example:27017,,host3.example:27017/db",
      }),
    /MONGODB_URI/,
  );
});

test("every MongoDB host is checked for localhost in production", () => {
  assert.throws(
    () =>
      loadEnv({
        ...productionMongoEnv,
        MONGODB_URI:
          "mongodb://user:pass@host1.example:27017,localhost:27017,host3.example:27017/db?replicaSet=rs0",
      }),
    /MONGODB_URI/,
  );
});

test("encoded password characters are accepted in MongoDB URIs", () => {
  assert.doesNotThrow(() =>
    loadEnv({
      NODE_ENV: "development",
      JWT_SECRET: MONGO_TEST_SECRET,
      MONGODB_URI: "mongodb://user:p%40ss%3Aword@host1.example:27017,host2.example:27017/db?authSource=admin",
    }),
  );
});
