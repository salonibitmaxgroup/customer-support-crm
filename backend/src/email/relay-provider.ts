import type { EmailMessage, EmailProvider, EmailProviderStatus, EmailSendResult } from "./types.js";

/**
 * Calls the Vercel-hosted SMTP relay over HTTPS. The relay owns the SMTP
 * connection; this provider only preserves the existing EmailProvider
 * contract, so queueing, retries, templates and notifications stay unchanged.
 */
export interface SmtpRelaySettings {
  url: string;
  secret: string;
  fromEmail?: string;
  fromName?: string;
  timeoutMs?: number;
}

export type RelayFetch = (input: string, init: RequestInit) => Promise<Response>;

interface RelayResponse {
  ok?: unknown;
  messageId?: unknown;
  accepted?: unknown;
  rejected?: unknown;
  responseCode?: unknown;
  response?: unknown;
  message?: unknown;
  error?: unknown;
}

const DEFAULT_TIMEOUT_MS = 25_000;

const stringList = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.map(String) : undefined;

export class RelayEmailProvider implements EmailProvider {
  // The relay is still an SMTP transport: keep the provider name so existing
  // notification, status and template logic keeps working.
  readonly name = "SMTP";

  private readonly settings: SmtpRelaySettings;
  private readonly fetchImpl: RelayFetch;

  constructor(settings: SmtpRelaySettings, fetchImpl: RelayFetch = fetch) {
    this.settings = settings;
    this.fetchImpl = fetchImpl;
  }

  /** POST one authenticated relay request. Never logs the secret or payload. */
  private async call(body: unknown): Promise<{ status: number; data: RelayResponse | null }> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      this.settings.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    );
    try {
      const response = await this.fetchImpl(this.settings.url, {
        method: "POST",
        headers: {
          authorization: "Bearer " + this.settings.secret,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const data = (await response.json().catch(() => null)) as RelayResponse | null;
      return { status: response.status, data };
    } finally {
      clearTimeout(timer);
    }
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    try {
      const { status, data } = await this.call({
        operation: "send",
        message: {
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
        },
      });

      if (status !== 200 || data?.ok !== true) {
        return { ok: false, error: "The email relay rejected the message" };
      }

      const accepted = stringList(data.accepted);
      const rejected = stringList(data.rejected);
      return {
        ok: true,
        ...(typeof data.messageId === "string" ? { messageId: data.messageId } : {}),
        ...(accepted === undefined ? {} : { accepted }),
        ...(rejected === undefined ? {} : { rejected }),
        ...(typeof data.responseCode === "number" ? { responseCode: data.responseCode } : {}),
        ...(typeof data.response === "string" ? { response: data.response.slice(0, 500) } : {}),
      };
    } catch {
      // Never include the relay URL, secret or message contents.
      return { ok: false, error: "The email relay could not be reached" };
    }
  }

  async verify(): Promise<EmailProviderStatus> {
    try {
      const { status, data } = await this.call({ operation: "verify" });
      if (status === 200 && data?.ok === true) {
        return {
          ok: true,
          message:
            typeof data.message === "string" ? data.message : "SMTP connection verified through the relay",
        };
      }
      return { ok: false, message: "The email relay could not verify the SMTP connection" };
    } catch {
      return { ok: false, message: "The email relay could not be reached" };
    }
  }
}
