import type { EmailSettingsEnvironment } from "../services/email-config.service.js";
import type { SmtpEnvironmentSettings } from "./provider-factory.js";

/** SMTP values without which no email can be authenticated. */
const REQUIRED_SMTP_VARIABLES = [
  "SMTP_HOST",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "SMTP_FROM_EMAIL",
] as const;

const toBoolean = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined || value.trim() === "") return fallback;
  const text = value.trim().toLowerCase();
  if (text === "true" || text === "1") return true;
  if (text === "false" || text === "0") return false;
  return fallback;
};

const toNumber = (value: string | undefined): number | undefined => {
  if (value === undefined || value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const isSet = (name: string): boolean => {
  const value = process.env[name];
  return value !== undefined && value.trim() !== "";
};

/** Names of the required SMTP variables that are missing. Never values. */
export function missingSmtpEnvironment(): string[] {
  return REQUIRED_SMTP_VARIABLES.filter((name) => !isSet(name));
}

/** Build SMTP settings from the server environment. Server-only. */
export function readSmtpEnvironment(): SmtpEnvironmentSettings | undefined {
  if (missingSmtpEnvironment().length > 0) return undefined;

  const host = process.env.SMTP_HOST as string;
  const user = process.env.SMTP_USER as string;
  const password = process.env.SMTP_PASSWORD as string;
  const fromEmail = process.env.SMTP_FROM_EMAIL as string;
  const connectionTimeout = toNumber(process.env.SMTP_CONNECTION_TIMEOUT);
  const greetingTimeout = toNumber(process.env.SMTP_GREETING_TIMEOUT);
  const socketTimeout = toNumber(process.env.SMTP_SOCKET_TIMEOUT);

  return {
    host,
    port: toNumber(process.env.SMTP_PORT) ?? 587,
    secure: toBoolean(process.env.SMTP_SECURE, false),
    requireTLS: toBoolean(process.env.SMTP_REQUIRE_TLS, true),
    user,
    password,
    fromEmail,
    ...(process.env.SMTP_FROM_NAME ? { fromName: process.env.SMTP_FROM_NAME } : {}),
    ...(connectionTimeout === undefined ? {} : { connectionTimeout }),
    ...(greetingTimeout === undefined ? {} : { greetingTimeout }),
    ...(socketTimeout === undefined ? {} : { socketTimeout }),
  };
}

/** Server-only email settings, read at call time (never at import time). */
export function getEmailSettingsEnvironment(): EmailSettingsEnvironment {
  const smtp = readSmtpEnvironment();
  return {
    encryptionKey: process.env.EMAIL_ENCRYPTION_KEY,
    googleClientId: process.env.GOOGLE_CLIENT_ID,
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
    googleRedirectUri: process.env.GOOGLE_REDIRECT_URI,
    stateSecret: process.env.GOOGLE_OAUTH_STATE_SECRET ?? process.env.JWT_SECRET,
    webUrl: process.env.WEB_URL ?? "http://localhost:3000",
    ...(smtp === undefined ? {} : { smtp }),
    missingSmtpVariables: missingSmtpEnvironment(),
  };
}
