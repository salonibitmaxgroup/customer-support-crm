import { randomBytes } from "node:crypto";
import type { EmailMessage, EmailProvider, EmailProviderStatus, EmailSendResult } from "./types.js";

/** Minimal Gmail surface, so tests can run without Google. */
export interface GmailSender {
  getProfileEmail(): Promise<string | undefined>;
  sendRaw(raw: string): Promise<void>;
}

export interface GoogleProviderSettings {
  refreshToken: string;
  fromEmail: string;
  fromName?: string;
}

const sanitizeHeader = (value: string): string => value.replace(/[\r\n]+/g, " ").trim();

/** Safe classification: never return provider text or tokens. */
const gmailFailure = (error: unknown): string => {
  const source = (typeof error === "object" && error !== null ? error : {}) as {
    code?: unknown;
    message?: unknown;
    response?: { status?: unknown };
  };
  const status =
    typeof source.code === "number"
      ? source.code
      : typeof source.response?.status === "number"
        ? source.response.status
        : undefined;
  const message = typeof source.message === "string" ? source.message.toLowerCase() : "";
  if (
    status === 401 ||
    status === 403 ||
    message.includes("invalid_grant") ||
    message.includes("invalid credentials")
  ) {
    return "Gmail authorization expired or was revoked. Reconnect the account.";
  }
  return "Gmail could not send the email";
};

const encodeHeader = (value: string): string =>
  "=?UTF-8?B?" + Buffer.from(sanitizeHeader(value), "utf8").toString("base64") + "?=";

/** Build a multipart MIME message encoded for the Gmail API. */
export function buildRawEmail(
  message: EmailMessage,
  fromEmail: string,
  fromName?: string,
): string {
  const boundary = "crm-" + randomBytes(8).toString("hex");
  const from =
    fromName === undefined
      ? fromEmail
      : '"' + sanitizeHeader(fromName).replace(/"/g, "") + '" <' + fromEmail + ">";
  const messageId =
    message.messageId ?? "<crm-" + randomBytes(12).toString("hex") + "@crm.local>";
  const lines = [
    "From: " + from,
    "To: " + sanitizeHeader(message.to),
    "Reply-To: " + sanitizeHeader(message.replyTo ?? fromEmail),
    "Subject: " + encodeHeader(message.subject),
    "Message-ID: " + sanitizeHeader(messageId),
    ...(message.inReplyTo === undefined
      ? []
      : ["In-Reply-To: " + sanitizeHeader(message.inReplyTo)]),
    ...(message.references === undefined || message.references.length === 0
      ? []
      : ["References: " + message.references.map(sanitizeHeader).join(" ")]),
    "MIME-Version: 1.0",
    'Content-Type: multipart/alternative; boundary="' + boundary + '"',
    "",
    "--" + boundary,
    "Content-Type: text/plain; charset=UTF-8",
    "",
    message.text,
    "--" + boundary,
    "Content-Type: text/html; charset=UTF-8",
    "",
    message.html,
    "--" + boundary + "--",
    "",
  ];
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}

/** Gmail API provider. OAuth details stay inside the injected sender. */
export class GoogleGmailProvider implements EmailProvider {
  readonly name = "GOOGLE";

  constructor(
    private readonly settings: GoogleProviderSettings,
    private readonly createSender: (refreshToken: string) => GmailSender,
  ) {}

  async send(message: EmailMessage): Promise<EmailSendResult> {
    try {
      const raw = buildRawEmail(message, this.settings.fromEmail, this.settings.fromName);
      await this.createSender(this.settings.refreshToken).sendRaw(raw);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: gmailFailure(error) };
    }
  }

  async verify(): Promise<EmailProviderStatus> {
    try {
      const email = await this.createSender(this.settings.refreshToken).getProfileEmail();
      return { ok: true, message: email ? "Gmail connected as " + email : "Gmail connected" };
    } catch (error) {
      return { ok: false, message: gmailFailure(error) };
    }
  }
}
