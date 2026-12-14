import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveSocketUrl } from "./socket-config.js";

test("uses the explicit socket URL and strips trailing slashes", () => {
  assert.equal(
    resolveSocketUrl(" https://socket.example.com/ ", "https://api.example.com"),
    "https://socket.example.com",
  );
});

test("falls back to the API URL when the socket URL is blank", () => {
  assert.equal(resolveSocketUrl("", "https://api.example.com/"), "https://api.example.com");
  assert.equal(resolveSocketUrl("   ", "https://api.example.com"), "https://api.example.com");
});

test("returns null when neither URL is configured", () => {
  assert.equal(resolveSocketUrl(undefined, undefined), null);
  assert.equal(resolveSocketUrl("", "  "), null);
});

test("never returns an empty string", () => {
  assert.notEqual(resolveSocketUrl("", ""), "");
});
