import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import { createRateLimiters, DEFAULT_RATE_LIMIT_SETTINGS } from "../src/middleware/rate-limit.js";
import { withServer } from "./helpers.js";

const buildApp = (max: number) => {
  const app = express();
  const limiters = createRateLimiters({
    ...DEFAULT_RATE_LIMIT_SETTINGS,
    refresh: { windowMs: 60_000, max },
  });
  app.post("/login", limiters.refresh, (_req, res) => {
    res.status(200).json({ ok: true });
  });
  return app;
};

test("sensitive route returns 429 with Retry-After and a consistent error body", async () => {
  await withServer(buildApp(2), async (baseUrl) => {
    const first = await fetch(`${baseUrl}/login`, { method: "POST" });
    const second = await fetch(`${baseUrl}/login`, { method: "POST" });
    const third = await fetch(`${baseUrl}/login`, { method: "POST" });

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(third.status, 429);

    const retryAfter = third.headers.get("retry-after");
    assert.ok(retryAfter !== null);
    assert.ok(Number(retryAfter) > 0);

    const body = (await third.json()) as { error?: { code?: string; message?: string } };
    assert.equal(body.error?.code, "RATE_LIMITED");
    assert.equal(body.error?.message, "Too many requests. Please try again later.");
  });
});

test("rate limiting can be disabled for environments that manage it upstream", async () => {
  const app = express();
  const limiters = createRateLimiters({ ...DEFAULT_RATE_LIMIT_SETTINGS, enabled: false });
  app.get("/unlimited", limiters.login, (_req, res) => res.status(200).json({ ok: true }));

  await withServer(app, async (baseUrl) => {
    for (let index = 0; index < 5; index += 1) {
      const response = await fetch(`${baseUrl}/unlimited`);
      assert.equal(response.status, 200);
    }
  });
});

