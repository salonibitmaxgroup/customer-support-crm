import assert from "node:assert/strict";
import { test } from "node:test";
import { createAccessToken, createRefreshToken } from "@crm/auth";
import express from "express";
import { createApp } from "../src/app.js";
import { createHealthRouter } from "../src/routes/health.routes.js";
import { silentLogger, TEST_JWT_SECRET, withServer } from "./helpers.js";

const app = createApp({ jwtSecret: TEST_JWT_SECRET, logger: silentLogger });
const superAdminId = "64b7f0c2a1b3c4d5e6f78902";

const postJson = (url: string, body: string): Promise<Response> =>
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });

const errorCode = async (response: Response): Promise<string> => {
  const body = (await response.json()) as { error?: { code?: string } };
  return body.error?.code ?? "";
};

test("GET /api/health is a liveness check without connection details", async () => {
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`);
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.status, "ok");
    assert.equal(typeof body.uptimeSeconds, "number");
    assert.equal(JSON.stringify(body).toLowerCase().includes("mongodb"), false);
    assert.equal(JSON.stringify(body).toLowerCase().includes("password"), false);
  });
});

test("GET /api/ready returns 503 when MongoDB is unavailable", async () => {
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/ready`);
    assert.equal(response.status, 503);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.status, "not_ready");
    assert.deepEqual(body.checks, { database: "down" });
    assert.equal(JSON.stringify(body).toLowerCase().includes("mongodb"), false);
  });
});

test("GET /api/ready returns 200 when the database ping succeeds", async () => {
  const readyApp = express();
  readyApp.use("/api", createHealthRouter({ checkDatabase: async () => true }));

  await withServer(readyApp, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/ready`);
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.status, "ready");
    assert.deepEqual(body.checks, { database: "up" });
  });
});

test("unknown routes return a JSON 404", async () => {
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(response.status, 404);
    assert.equal(await errorCode(response), "NOT_FOUND");
  });
});

test("invalid JSON is rejected without echoing the body", async () => {
  await withServer(app, async (baseUrl) => {
    const response = await postJson(`${baseUrl}/api/auth/login`, "{not json");
    assert.equal(response.status, 400);
    const text = await response.text();
    assert.equal(text.includes("not json"), false);
    const body = JSON.parse(text) as { error?: { code?: string } };
    assert.equal(body.error?.code, "INVALID_JSON");
  });
});

test("login validation rejects a missing email and password", async () => {
  await withServer(app, async (baseUrl) => {
    const response = await postJson(`${baseUrl}/api/auth/login`, "{}");
    assert.equal(response.status, 400);
    const body = (await response.json()) as {
      error?: { code?: string; details?: Array<{ field?: string }> };
    };
    assert.equal(body.error?.code, "VALIDATION_ERROR");
    const fields = (body.error?.details ?? []).map((detail) => detail.field);
    assert.ok(fields.includes("email"));
    assert.ok(fields.includes("password"));
  });
});

test("refresh validation requires a token", async () => {
  await withServer(app, async (baseUrl) => {
    const response = await postJson(`${baseUrl}/api/auth/refresh`, "{}");
    assert.equal(response.status, 400);
    assert.equal(await errorCode(response), "VALIDATION_ERROR");
  });
});

test("refresh rejects an invalid token with a generic unauthorized response", async () => {
  await withServer(app, async (baseUrl) => {
    const response = await postJson(
      `${baseUrl}/api/auth/refresh`,
      JSON.stringify({ refreshToken: "not-a-token" }),
    );
    assert.equal(response.status, 401);
    const body = (await response.json()) as { error?: { code?: string; message?: string } };
    assert.equal(body.error?.code, "UNAUTHORIZED");
    assert.equal(body.error?.message, "Invalid or expired refresh token");
  });
});

test("GET /api/auth/me requires an access token", async () => {
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(response.status, 401);
    assert.equal(await errorCode(response), "UNAUTHORIZED");
  });
});

test("access middleware rejects a non-Bearer authorization header", async () => {
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { authorization: "Basic abc123" },
    });
    assert.equal(response.status, 401);
    assert.equal(await errorCode(response), "UNAUTHORIZED");
  });
});

test("access middleware rejects a refresh token used as a Bearer token", async () => {
  const refreshToken = await createRefreshToken(
    { userId: superAdminId, role: "SUPER_ADMIN" },
    TEST_JWT_SECRET,
  );
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { authorization: `Bearer ${refreshToken}` },
    });
    assert.equal(response.status, 401);
    assert.equal(await errorCode(response), "UNAUTHORIZED");
  });
});

test("access middleware rejects a tampered access token", async () => {
  const accessToken = await createAccessToken(
    { userId: superAdminId, role: "SUPER_ADMIN" },
    TEST_JWT_SECRET,
  );
  const tampered = `${accessToken.slice(0, -2)}xx`;
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { authorization: `Bearer ${tampered}` },
    });
    assert.equal(response.status, 401);
    assert.equal(await errorCode(response), "UNAUTHORIZED");
  });
});

