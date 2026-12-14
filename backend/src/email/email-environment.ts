import type { EmailSettingsEnvironment } from "../services/email-config.service.js";
import type { SmtpEnvironmentSettings } from "./provider-factory.js";
import type { SmtpRelaySettings } from "./relay-provider.js";

/**
 * SMTP values without which no email can be authenticated.
 *
 * The first name is canonical. Aliases keep deployments that use another
 * common name working; the canonical name always wins when both are set.
 */
const REQUIRED_SMTP_VARIABLES = [
  { name: "SMTP_HOST", aliases: [] },
  { name: "SMTP_USER", aliases: [] },
  { name: "SMTP_PASSWORD", aliases: ["SMTP_PASS"] },
  { name: "SMTP_FROM_EMAIL", aliases: ["EMAIL_FROM"] },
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

/** First non-empty value among the given variable names. Never logs values. */
const firstNonEmpty = (...names: readonly string[]): string | undefined => {
  for (const name of names) {
    const value = process.env[name];
    if (value !== undefined && value.trim() !== "") return value;
  }
  return undefined;
};

/** Names of the required SMTP variables that are missing. Never values. */
export function missingSmtpEnvironment(): string[] {
  return REQUIRED_SMTP_VARIABLES.filter(
    (entry) => firstNonEmpty(entry.name, ...entry.aliases) === undefined,
  ).map((entry) => entry.name);
}

/** Build SMTP settings from the server environment. Server-only. */
export function readSmtpEnvironment(): SmtpEnvironmentSettings | undefined {
  if (missingSmtpEnvironment().length > 0) return undefined;

  const host = firstNonEmpty("SMTP_HOST") as string;
  const user = firstNonEmpty("SMTP_USER") as string;
  // Canonical names take priority; aliases are the documented fallback.
  const password = firstNonEmpty("SMTP_PASSWORD", "SMTP_PASS") as string;
  const fromEmail = firstNonEmpty("SMTP_FROM_EMAIL", "EMAIL_FROM") as string;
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

/**
 * Relay settings for deployments where direct SMTP egress is blocked (for
 * example Render Free). The relay owns the SMTP connection, so SMTP_HOST,
 * SMTP_USER and SMTP_PASSWORD are not required on the API. Returns undefined
 * unless both the URL and the shared secret are set.
 */
export function readSmtpRelayEnvironment(): SmtpRelaySettings | undefined {
  const url = firstNonEmpty("SMTP_RELAY_URL");
  const secret = firstNonEmpty("SMTP_RELAY_SECRET");
  if (url === undefined || secret === undefined) return undefined;

  const fromEmail = firstNonEmpty("SMTP_FROM_EMAIL", "EMAIL_FROM", "SMTP_USER");
  const fromName = firstNonEmpty("SMTP_FROM_NAME");
  const timeout = toNumber(process.env.SMTP_RELAY_TIMEOUT_MS);

  return {
    url: url.trim().replace(/\/+$/, ""),
    secret,
    ...(fromEmail === undefined ? {} : { fromEmail }),
    ...(fromName === undefined ? {} : { fromName }),
    ...(timeout === undefined ? {} : { timeoutMs: timeout }),
  };
}

/** Server-only email settings, read at call time (never at import time). */
export function getEmailSettingsEnvironment(): EmailSettingsEnvironment {
  const smtp = readSmtpEnvironment();
  const smtpRelay = readSmtpRelayEnvironment();
  return {
    encryptionKey: process.env.EMAIL_ENCRYPTION_KEY,
    googleClientId: process.env.GOOGLE_CLIENT_ID,
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
    googleRedirectUri: process.env.GOOGLE_REDIRECT_URI,
    stateSecret: process.env.GOOGLE_OAUTH_STATE_SECRET ?? process.env.JWT_SECRET,
    webUrl: process.env.WEB_URL ?? "http://localhost:3000",
    ...(smtp === undefined ? {} : { smtp }),
    ...(smtpRelay === undefined ? {} : { smtpRelay }),
    missingSmtpVariables: missingSmtpEnvironment(),
  };
}
