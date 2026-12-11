/**
 * Shared Email configuration contracts.
 *
 * Pure TypeScript types only: no credentials, no provider internals.
 */

export type EmailProviderName = "SMTP" | "GOOGLE";

/**
 * SMTP status derived from the server environment. The password is never
 * part of any response; only whether one is configured.
 */
export interface SmtpStatus {
  configured: boolean;
  source: "ENVIRONMENT" | "TENANT";
  host?: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  user?: string;
  fromEmail?: string;
  fromName?: string;
  hasPassword: boolean;
  /** Names of missing environment variables. Never their values. */
  missingVariables?: string[];
}

export interface GoogleStatus {
  /** Google OAuth application credentials are configured on the server. */
  configured: boolean;
  connected: boolean;
  email?: string;
  connectedAt?: string;
}

export interface EmailNotificationPreferences {
  ticketCreated: boolean;
  ticketAssigned: boolean;
  publicReply: boolean;
  statusChanged: boolean;
  priorityChanged: boolean;
}

export interface EmailConfigurationStatus {
  provider: EmailProviderName;
  smtp?: SmtpStatus;
  google: GoogleStatus;
  notifications: EmailNotificationPreferences;
  /** Admins can pause outbound email without deleting the configuration. */
  enabled?: boolean;
  /** EMAIL_ENCRYPTION_KEY is present, so credentials can be stored. */
  encryptionConfigured: boolean;
}

export interface SaveSmtpConfigurationInput {
  host: string;
  port: number;
  secure: boolean;
  requireTLS?: boolean;
  user?: string;
  /** Omit to keep the stored password. */
  password?: string;
  fromEmail: string;
  fromName?: string;
}

export interface UpdateNotificationPreferencesInput {
  ticketCreated?: boolean;
  ticketAssigned?: boolean;
  publicReply?: boolean;
  statusChanged?: boolean;
  priorityChanged?: boolean;
}

/**
 * Result of a connection or send test. A successful send only means the SMTP
 * server accepted the message - never confirmed inbox delivery.
 */
export interface EmailOperationResult {
  ok: boolean;
  message: string;
  /** SMTP message id, when the provider returned one. */
  messageId?: string;
  acceptedCount?: number;
  rejectedCount?: number;
  /** Only returned to the authenticated administrator who ran the test. */
  rejectedRecipients?: string[];
  responseCode?: number;
}

export interface GoogleAuthorizationResponse {
  authorizationUrl: string;
}



