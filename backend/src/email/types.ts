import type { EmailProviderName } from "@crm/database";

/** One email to deliver. Rendered content only: no secrets. */
export interface EmailMessage {
  to: string;
  /** Optional secondary recipients. Never used by notification rules. */
  cc?: string[];
  bcc?: string[];
  subject: string;
  html: string;
  text: string;
  /** Stable thread metadata. Values are generated server-side. */
  messageId?: string;
  inReplyTo?: string;
  references?: string[];
  replyTo?: string;
}

export interface EmailSendResult {
  ok: boolean;
  /** Safe, generic message. Never provider credentials. */
  error?: string;
  /** SMTP acceptance details, for diagnostics. Not proof of delivery. */
  messageId?: string;
  accepted?: string[];
  rejected?: string[];
  responseCode?: number;
  response?: string;
}

export interface EmailProviderStatus {
  ok: boolean;
  message: string;
}

/** Shared provider interface implemented by SMTP and Gmail. */
export interface EmailProvider {
  readonly name: EmailProviderName;
  send(message: EmailMessage): Promise<EmailSendResult>;
  verify(): Promise<EmailProviderStatus>;
}

