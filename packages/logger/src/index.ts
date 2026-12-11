import pino from "pino";
import type { Level, Logger as PinoLogger } from "pino";

/**
 * Shared structured logger for server-side CRM services.
 * This package is for the API and worker only. Never bundle it into the
 * browser dashboard or the customer widget.
 */

// Fields that must never be written to logs in clear text.
// "*.field" covers the same key nested one level deep (for example user.password).
const REDACT_PATHS = [
  "password",
  "*.password",
  "token",
  "*.token",
  "accessToken",
  "*.accessToken",
  "refreshToken",
  "*.refreshToken",
  "jwt",
  "*.jwt",
  "secret",
  "*.secret",
  "authorization",
  "*.authorization",
  "cookie",
  "*.cookie",
  "req.headers.authorization",
  "req.headers.cookie",
  "headers.authorization",
  "headers.cookie",
];

export interface CreateLoggerOptions {
  /** Name of the application or component, for example "api" or "worker". */
  service: string;
  /** Pino log level. Defaults to "info". */
  level?: Level;
}

// Re-export Pino's logger type so consumers depend on this package,
// not on pino directly.
export type Logger = PinoLogger;

export function createLogger({ service, level = "info" }: CreateLoggerOptions): Logger {
  return pino({
    level,
    // base replaces Pino's default pid/hostname fields with our service name,
    // so every record carries it as structured metadata.
    base: { service },
    // Replace sensitive values instead of dropping the keys, so the shape of
    // the record stays readable while the value stays hidden.
    redact: {
      paths: REDACT_PATHS,
      censor: "[REDACTED]",
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}
