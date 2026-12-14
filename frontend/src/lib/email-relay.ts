import { createHash, timingSafeEqual } from "node:crypto";
import nodemailer, { type SendMailOptions, type Transporter } from "nodemailer";
import { z } from "zod";

/**
 * Protected SMTP relay used by the Render-hosted API when direct SMTP egress
 * is blocked. This module owns no CRM business logic: it validates one
 * machine-to-machine request and hands the message to Nodemailer.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(EMAIL_PATTERN, "Invalid email address");

const recipientsSchema = z.union([
  emailSchema,
  z.array(emailSchema).min(1).max(50),
]);

export const relayMessageSchema = z
  .object({
    to: recipientsSchema,
    subject: z.string().trim().min(1).max(500),
    text: z.string().max(200_000).optional(),
    html: z.string().max(200_000).optional(),
    cc: z.array(emailSchema).max(50).optional(),
    bcc: z.array(emailSchema).max(50).optional(),
    replyTo: emailSchema.optional(),
    // Threading metadata preserved from the existing email flow.
    messageId: z.string().min(1).max(998).optional(),
    inReplyTo: z.string().min(1).max(998).optional(),
    references: z.array(z.string().min(1).max(998)).max(50).optional(),
  })
  .strict()
  .refine((message) => message.text !== undefined || message.html !== undefined, {
    message: "text or html is required",
  });

export const relayRequestSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("send"), message: relayMessageSchema }).strict(),
  z.object({ operation: z.literal("verify") }).strict(),
]);

export type RelayRequest = z.infer<typeof relayRequestSchema>;

const jsonResponse = (status: number, body: Record<string, unknown>): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

/**
 * Constant-time Bearer check. Both values are hashed first so the comparison
 * never depends on the supplied token length.
 */
export function isAuthorizedRelayRequest(
  authorization: string | null,
  secret: string | undefined,
): boolean {
  if (secret === undefined || secret.length === 0 || authorization === null) return false;
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  if (!match) return false;
  const provided = createHash("sha256").update(match[1] ?? "", "utf8").digest();
  const expected = createHash("sha256").update(secret, "utf8").digest();
  return timingSafeEqual(provided, expected);
}

export interface RelaySender {
  fromEmail: string;
  fromName?: string;
}

/** Sender comes only from server-side configuration, never from the body. */
export function resolveRelaySender(): RelaySender | null {
  const fromEmail = process.env.SMTP_FROM_EMAIL?.trim() || process.env.EMAIL_FROM?.trim();
  if (!fromEmail) return null;
  const fromName = process.env.SMTP_FROM_NAME?.trim();
  return { fromEmail, ...(fromName ? { fromName } : {}) };
}

let cachedTransporter: Transporter | null = null;

/** Server-only Nodemailer transport. Credentials never leave this module. */
export function getRelayTransporter(): Transporter {
  if (cachedTransporter) return cachedTransporter;

  const host = process.env.SMTP_HOST?.trim() || "mail.btclienterminal.com";
  const port = Number(process.env.SMTP_PORT ?? 465);
  // Port 465 is implicit TLS. Never downgrade it to plain text.
  const secure = port === 465 ? true : process.env.SMTP_SECURE === "true";
  const user = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_PASSWORD || process.env.SMTP_PASS;
  const number = (name: string, fallback: number): number => {
    const parsed = Number(process.env[name]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };

  cachedTransporter = nodemailer.createTransport({
    host,
    port,
    secure,
    ...(user && password ? { auth: { user, pass: password } } : {}),
    tls: { rejectUnauthorized: true },
    connectionTimeout: number("SMTP_CONNECTION_TIMEOUT", 10_000),
    greetingTimeout: number("SMTP_GREETING_TIMEOUT", 10_000),
    socketTimeout: number("SMTP_SOCKET_TIMEOUT", 20_000),
  });
  return cachedTransporter;
}

export interface RelaySendInfo {
  messageId?: string;
  accepted?: unknown[];
  rejected?: unknown[];
  response?: string;
}

export interface RelayHandlerDeps {
  secret?: string;
  sender?: () => RelaySender | null;
  sendMail?: (message: SendMailOptions) => Promise<RelaySendInfo>;
  verify?: () => Promise<unknown>;
  timeoutMs?: number;
}

const errorCode = (error: unknown): string | undefined => {
  if (typeof error !== "object" || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
};

const isTimeout = (error: unknown): boolean =>
  errorCode(error) === "ETIMEDOUT" ||
  (typeof error === "object" && error !== null && (error as { name?: unknown }).name === "AbortError");

const withTimeout = <T>(work: Promise<T>, timeoutMs: number): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Object.assign(new Error("Relay timeout"), { code: "ETIMEDOUT" })),
      timeoutMs,
    );
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });

const formatSender = (sender: RelaySender): string =>
  sender.fromName === undefined
    ? sender.fromEmail
    : '"' + sender.fromName.replace(/"/g, "") + '" <' + sender.fromEmail + ">";

/**
 * Build the POST handler. Dependencies are injectable so tests never open a
 * real SMTP connection.
 */
export function createRelayPost(
  deps: RelayHandlerDeps = {},
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    const secret = deps.secret ?? process.env.SMTP_RELAY_SECRET;
    if (secret === undefined || secret.length < 32) {
      return jsonResponse(503, { ok: false, error: "Relay is not configured" });
    }
    if (!isAuthorizedRelayRequest(request.headers.get("authorization"), secret)) {
      return jsonResponse(401, { ok: false, error: "Unauthorized" });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonResponse(400, { ok: false, error: "Invalid JSON" });
    }

    const parsed = relayRequestSchema.safeParse(body);
    if (!parsed.success) {
      return jsonResponse(400, { ok: false, error: "Invalid payload" });
    }

    const timeoutMs =
      deps.timeoutMs ?? Number(process.env.SMTP_RELAY_TIMEOUT_MS ?? 25_000);

    if (parsed.data.operation === "verify") {
      try {
        const verify = deps.verify ?? (() => getRelayTransporter().verify());
        await withTimeout(Promise.resolve(verify()), timeoutMs);
        return jsonResponse(200, { ok: true, message: "SMTP connection verified" });
      } catch (error) {
        // Log only a safe code, never the SMTP message or credentials.
        console.error("[email-relay] SMTP verification failed", {
          code: errorCode(error) ?? "UNKNOWN",
        });
        return jsonResponse(isTimeout(error) ? 504 : 502, {
          ok: false,
          error: isTimeout(error) ? "SMTP verification timed out" : "SMTP verification failed",
        });
      }
    }

    const sender = (deps.sender ?? resolveRelaySender)();
    if (sender === null) {
      return jsonResponse(503, { ok: false, error: "Sender address is not configured" });
    }

    const message = parsed.data.message;
    const mail: SendMailOptions = {
      from: formatSender(sender),
      to: message.to,
      subject: message.subject,
      ...(message.text === undefined ? {} : { text: message.text }),
      ...(message.html === undefined ? {} : { html: message.html }),
      ...(message.cc === undefined ? {} : { cc: message.cc }),
      ...(message.bcc === undefined ? {} : { bcc: message.bcc }),
      ...(message.replyTo === undefined ? {} : { replyTo: message.replyTo }),
      ...(message.messageId === undefined ? {} : { messageId: message.messageId }),
      ...(message.inReplyTo === undefined ? {} : { inReplyTo: message.inReplyTo }),
      ...(message.references === undefined ? {} : { references: message.references }),
    };

    try {
      const sendMail = deps.sendMail ?? ((mailOptions) => getRelayTransporter().sendMail(mailOptions));
      const info = await withTimeout(sendMail(mail), timeoutMs);
      return jsonResponse(200, {
        ok: true,
        ...(typeof info.messageId === "string" ? { messageId: info.messageId } : {}),
        ...(Array.isArray(info.accepted) ? { accepted: info.accepted.map(String) } : {}),
        ...(Array.isArray(info.rejected) ? { rejected: info.rejected.map(String) } : {}),
      });
    } catch (error) {
      // Never log the message, recipients or SMTP response text.
      console.error("[email-relay] SMTP send failed", {
        code: errorCode(error) ?? "UNKNOWN",
      });
      return jsonResponse(isTimeout(error) ? 504 : 502, {
        ok: false,
        error: isTimeout(error) ? "SMTP delivery timed out" : "SMTP delivery failed",
      });
    }
  };
}
