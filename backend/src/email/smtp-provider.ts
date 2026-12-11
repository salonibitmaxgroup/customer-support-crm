import { createHash } from "node:crypto";
import nodemailer, { type Transporter } from "nodemailer";
import type { EmailMessage, EmailProvider, EmailProviderStatus, EmailSendResult } from "./types.js";

export interface SmtpProviderSettings {
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  user?: string;
  password?: string;
  fromEmail: string;
  fromName?: string;
  connectionTimeout?: number;
  greetingTimeout?: number;
  socketTimeout?: number;
}

type TransportFactory = (options: Parameters<typeof nodemailer.createTransport>[0]) => Transporter;

// One pooled transporter per configuration. A hash of the password is part of
// the key so a changed credential gets a new transport; the password itself is
// never stored in the key.
const transportCache = new Map<string, Transporter>();

const passwordFingerprint = (password: string | undefined): string =>
  createHash("sha256").update(password ?? "", "utf8").digest("hex");

const transportKey = (settings: SmtpProviderSettings): string =>
  JSON.stringify([
    settings.host,
    settings.port,
    settings.secure,
    settings.requireTLS,
    settings.user,
    passwordFingerprint(settings.password),
    settings.fromEmail,
    settings.connectionTimeout,
    settings.greetingTimeout,
    settings.socketTimeout,
  ]);

const getCachedTransport = (
  key: string,
  create: () => Transporter,
): Transporter => {
  const existing = transportCache.get(key);
  if (existing) return existing;
  const created = create();
  transportCache.set(key, created);
  return created;
};

/** Safe subset of a Nodemailer error. Never credentials or message content. */
export interface SmtpFailureDetails {
  code?: string;
  command?: string;
  responseCode?: number;
  message: string;
}

const MAX_MESSAGE_LENGTH = 500;

/** Remove the password and anything that looks like a credential. */
const sanitize = (value: string, password?: string): string => {
  let result = value;
  if (password !== undefined && password.length > 0) {
    result = result.split(password).join("[redacted]");
  }
  return result
    .replace(/(pass(word)?|auth)\s*[:=]\s*\S+/gi, "$1=[redacted]")
    .slice(0, MAX_MESSAGE_LENGTH);
};

const describeFailure = (error: unknown, password?: string): SmtpFailureDetails => {
  const source = (typeof error === "object" && error !== null ? error : {}) as {
    code?: unknown;
    command?: unknown;
    responseCode?: unknown;
    message?: unknown;
  };
  const message = typeof source.message === "string" ? source.message : "Unknown SMTP error";
  return {
    ...(typeof source.code === "string" ? { code: source.code } : {}),
    ...(typeof source.command === "string" ? { command: source.command } : {}),
    ...(typeof source.responseCode === "number" ? { responseCode: source.responseCode } : {}),
    message: sanitize(message, password),
  };
};

/** Server-side only. No password, no message body, no raw error object. */
const logFailure = (details: SmtpFailureDetails): void => {
  console.error("[email] SMTP failure " + JSON.stringify(details));
};

/** Safe, useful summary for the admin. Raw provider errors stay in the log. */
const publicMessage = (details: SmtpFailureDetails): string => {
  if (details.code === "EAUTH" || details.responseCode === 535) {
    return "SMTP authentication failed. Check the username and app password.";
  }
  if (details.message.toLowerCase().includes("certificate")) {
    return "SMTP TLS certificate could not be verified.";
  }
  if (
    details.code === "ETLS" ||
    details.code === "ESOCKET" ||
    details.code === "ECONNECTION" ||
    details.code === "ETIMEDOUT" ||
    details.code === "EDNS"
  ) {
    return "SMTP connection failed. Check the host, port and TLS mode.";
  }
  return "SMTP operation failed.";
};

/** Generic SMTP provider backed by Nodemailer. */
export class SmtpEmailProvider implements EmailProvider {
  readonly name = "SMTP";

  private readonly transporter: Transporter;
  private readonly from: string;
  private readonly fromEmail: string;
  private readonly password?: string;

  constructor(
    settings: SmtpProviderSettings,
    createTransport: TransportFactory = nodemailer.createTransport,
  ) {
    this.password = settings.password;
    const options = {
      host: settings.host,
      port: settings.port,
      secure: settings.secure,
      requireTLS: settings.requireTLS,
      ...(settings.user === undefined
        ? {}
        : { auth: { user: settings.user, pass: settings.password ?? "" } }),
      ...(settings.connectionTimeout === undefined
        ? {}
        : { connectionTimeout: settings.connectionTimeout }),
      ...(settings.greetingTimeout === undefined
        ? {}
        : { greetingTimeout: settings.greetingTimeout }),
      ...(settings.socketTimeout === undefined ? {} : { socketTimeout: settings.socketTimeout }),
      // Certificate verification is never disabled.
      tls: { rejectUnauthorized: true },
    };
    this.transporter =
      createTransport === nodemailer.createTransport
        ? getCachedTransport(transportKey(settings), () => createTransport(options))
        : createTransport(options);
    this.fromEmail = settings.fromEmail;
    this.from =
      settings.fromName === undefined
        ? settings.fromEmail
        : '"' + settings.fromName.replace(/"/g, "") + '" <' + settings.fromEmail + ">";
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    try {
      const info = await this.transporter.sendMail({
        from: this.from,
        to: message.to,
        replyTo: message.replyTo ?? this.fromEmail,
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(message.messageId === undefined ? {} : { messageId: message.messageId }),
        ...(message.inReplyTo === undefined ? {} : { inReplyTo: message.inReplyTo }),
        ...(message.references === undefined ? {} : { references: message.references }),
      });

      // SMTP acceptance only. The result never claims inbox delivery.
      const response = typeof info.response === "string" ? info.response : undefined;
      const responseCode =
        response === undefined ? undefined : Number.parseInt(response.slice(0, 3), 10);

      return {
        ok: true,
        ...(typeof info.messageId === "string" ? { messageId: info.messageId } : {}),
        accepted: (info.accepted ?? []).map(String),
        rejected: (info.rejected ?? []).map(String),
        ...(responseCode !== undefined && Number.isFinite(responseCode) ? { responseCode } : {}),
        ...(response === undefined ? {} : { response: sanitize(response, this.password) }),
      };
    } catch (error) {
      const details = describeFailure(error, this.password);
      logFailure(details);
      return { ok: false, error: publicMessage(details) };
    }
  }

  async verify(): Promise<EmailProviderStatus> {
    try {
      await this.transporter.verify();
      return { ok: true, message: "SMTP connection verified" };
    } catch (error) {
      const details = describeFailure(error, this.password);
      logFailure(details);
      return { ok: false, message: publicMessage(details) };
    }
  }
}


