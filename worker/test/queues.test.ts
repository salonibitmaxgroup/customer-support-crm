import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_JOB_OPTIONS, QUEUE_NAMES } from "../src/queues.js";

test("queue names are unique and stable", () => {
  const names = Object.values(QUEUE_NAMES);

  assert.equal(new Set(names).size, names.length);
  assert.deepEqual([...names].sort(), [
    "email-processing",
    "notifications",
    "ticket-assignment",
  ]);
});

test("default job options retry with exponential backoff", () => {
  assert.equal(DEFAULT_JOB_OPTIONS.attempts, 3);
  assert.equal(DEFAULT_JOB_OPTIONS.backoff?.type, "exponential");
  assert.ok((DEFAULT_JOB_OPTIONS.backoff?.delay ?? 0) > 0);
});
