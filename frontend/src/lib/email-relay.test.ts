import assert from "node:assert/strict";
import { test } from "node:test";
import type { SendMailOptions } from "nodemailer";
import {
  createRelayPost,
  isAuthorizedRelayRequest,
  type RelayHandlerDeps,
  type RelaySendInfo,
} from "./email-relay.js";

const SECRET = "test-relay-secret-that-is-long-enough-123456";
const SENDER = { fromEmail: "support@example.com", fromName: "Support" };

const request = (body: unknown, authorization?: string): Request =>
  new Request("https://crm.example.com/api/email/relay", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(authorization === undefined ? {} : { authorization }),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const handler = (deps: RelayHandlerDeps = {}) =>
  createRelayPost({
    secret: SECRET,
    sender: () => SENDER,
    timeoutMs: 100,
    ...deps,
  });

const sendBody = {
  operation: "send",
  message: {
    to: "customer@example.com",
    subject: "Ticket update",
    text: "Hello",
    html: "<p>Hello</p>",
    cc: ["cc@example.com"],
    bcc: ["bcc@example.com"],
    replyTo: "reply@example.com",
  },
};

test("the relay rejects a missing or incorrect Bearer secret", async () => {
  let sent = 0;
  const post = handler({
    sendMail: async () => {
      sent += 1;
      return {};
    },
  });

  assert.equal((await post(request(sendBody))).status, 401);
  assert.equal((await post(request(sendBody, "Bearer wrong-secret"))).status, 401);
  assert.equal((await post(request(sendBody, "Basic " + SECRET))).status, 401);
  assert.equal(sent, 0);
});

test("the relay accepts the correct Bearer secret", async () => {
  const post = handler({ sendMail: async () => ({ messageId: "ok" }) });
  const response = await post(request(sendBody, "Bearer " + SECRET));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
});

test("the Bearer comparison accepts only the exact secret", () => {
  assert.equal(isAuthorizedRelayRequest("Bearer " + SECRET, SECRET), true);
  assert.equal(isAuthorizedRelayRequest("Bearer " + SECRET + "x", SECRET), false);
  assert.equal(isAuthorizedRelayRequest("Bearer ", SECRET), false);
  assert.equal(isAuthorizedRelayRequest(null, SECRET), false);
  assert.equal(isAuthorizedRelayRequest("Bearer " + SECRET, undefined), false);
});

test("the relay rejects malformed JSON and invalid payloads", async () => {
  let sent = 0;
  const post = handler({
    sendMail: async () => {
      sent += 1;
      return {};
    },
  });
  const auth = "Bearer " + SECRET;

  assert.equal((await post(request("{not-json", auth))).status, 400);
  assert.equal(
    (await post(request({ operation: "send", message: { to: "not-an-email", subject: "x", text: "y" } }, auth))).status,
    400,
  );
  assert.equal(
    (await post(request({ operation: "send", message: { to: "a@example.com", subject: "x" } }, auth))).status,
    400,
  );
  // A client can never choose the sender.
  assert.equal(
    (await post(request({ operation: "send", message: { ...sendBody.message, from: "evil@example.com" } }, auth))).status,
    400,
  );
  assert.equal(sent, 0);
});

test("the relay forwards the supported message fields to Nodemailer", async () => {
  let captured: SendMailOptions | undefined;
  const post = handler({
    sendMail: async (mail): Promise<RelaySendInfo> => {
      captured = mail;
      return { messageId: "message-1", accepted: ["customer@example.com"], rejected: [] };
    },
  });

  const response = await post(request(sendBody, "Bearer " + SECRET));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.messageId, "message-1");

  assert.equal(captured?.from, '"Support" <support@example.com>');
  assert.equal(captured?.to, "customer@example.com");
  assert.equal(captured?.subject, "Ticket update");
  assert.equal(captured?.text, "Hello");
  assert.equal(captured?.html, "<p>Hello</p>");
  assert.deepEqual(captured?.cc, ["cc@example.com"]);
  assert.deepEqual(captured?.bcc, ["bcc@example.com"]);
  assert.equal(captured?.replyTo, "reply@example.com");
});

test("the relay returns a generic failure for SMTP errors", async () => {
  const post = handler({
    sendMail: async () => {
      throw Object.assign(new Error("535 invalid login for customer@example.com"), { code: "EAUTH" });
    },
  });

  const response = await post(request(sendBody, "Bearer " + SECRET));
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.error, "SMTP delivery failed");
  assert.doesNotMatch(JSON.stringify(body), /535|customer@example.com|password/i);
});

test("the relay reports a timeout when Nodemailer does not settle", async () => {
  const post = handler({
    timeoutMs: 20,
    sendMail: () => new Promise<RelaySendInfo>(() => undefined),
  });

  const response = await post(request(sendBody, "Bearer " + SECRET));
  assert.equal(response.status, 504);
  assert.equal((await response.json()).error, "SMTP delivery timed out");
});

test("the relay verifies the SMTP connection without sending mail", async () => {
  let verified = 0;
  let sent = 0;
  const post = handler({
    verify: async () => {
      verified += 1;
    },
    sendMail: async () => {
      sent += 1;
      return {};
    },
  });

  const response = await post(request({ operation: "verify" }, "Bearer " + SECRET));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
  assert.equal(verified, 1);
  assert.equal(sent, 0);
});

test("the relay reports verification failures and timeouts", async () => {
  const failed = handler({ verify: async () => Promise.reject(Object.assign(new Error("nope"), { code: "EAUTH" })) });
  assert.equal((await failed(request({ operation: "verify" }, "Bearer " + SECRET))).status, 502);

  const timedOut = handler({ timeoutMs: 20, verify: () => new Promise(() => undefined) });
  assert.equal((await timedOut(request({ operation: "verify" }, "Bearer " + SECRET))).status, 504);
});

test("the relay refuses to send without a configured sender", async () => {
  const post = handler({ sender: () => null });
  const response = await post(request(sendBody, "Bearer " + SECRET));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).ok, false);
});

test("the relay fails closed when the shared secret is too short", async () => {
  const post = createRelayPost({
    secret: "short",
    sender: () => SENDER,
    sendMail: async () => ({}),
  });
  const response = await post(request(sendBody, "Bearer short"));
  assert.equal(response.status, 503);
});
