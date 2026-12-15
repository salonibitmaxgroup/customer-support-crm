import assert from "node:assert/strict";
import { test } from "node:test";
import { LiveChatOutbox } from "./livechat-outbox.js";

const sequentialIds = () => {
  let next = 0;
  return () => `id-${++next}`;
};

test("retries the same text with the same client message id after a lost ack", () => {
  const outbox = new LiveChatOutbox(sequentialIds());

  const first = outbox.prepare("My printer is offline");
  assert.equal(first.retry, false);
  assert.equal(first.clientMessageId, "id-1");

  // No acknowledgement arrived: the send must be retryable with the same id.
  const retry = outbox.prepare("My printer is offline");
  assert.equal(retry.retry, true);
  assert.equal(retry.clientMessageId, first.clientMessageId);
});

test("clears the pending id only after the matching acknowledgement", () => {
  const outbox = new LiveChatOutbox(sequentialIds());
  const pending = outbox.prepare("Hello");

  outbox.acknowledge("some-other-id");
  assert.notEqual(outbox.current, null);

  outbox.acknowledge(pending.clientMessageId);
  assert.equal(outbox.current, null);

  // The next message is a new logical message.
  assert.equal(outbox.prepare("Hello").clientMessageId, "id-2");
});

test("changed text becomes a new logical message", () => {
  const outbox = new LiveChatOutbox(sequentialIds());
  const first = outbox.prepare("Hello");
  const second = outbox.prepare("Hello, are you there?");

  assert.equal(first.retry, false);
  assert.equal(second.retry, false);
  assert.notEqual(second.clientMessageId, first.clientMessageId);
});

test("a late acknowledgement cannot clear a newer pending message", () => {
  const outbox = new LiveChatOutbox(sequentialIds());
  const first = outbox.prepare("First");
  const second = outbox.prepare("Second");

  outbox.acknowledge(first.clientMessageId);
  assert.equal(outbox.current?.clientMessageId, second.clientMessageId);

  outbox.acknowledge(second.clientMessageId);
  assert.equal(outbox.current, null);
});
