import { z } from "zod";

/**
 * Shared environment configuration for the CRM platform.
 * Validation runs only when loadEnv() is called, never at import time.
 */

// Placeholder shipped in the environment template. It must never be accepted
// as a real signing secret.
const EXAMPLE_JWT_SECRET = "replace_with_a_secure_random_secret";

// Convert numeric strings (ports) into numbers before schema validation.
const toNumber = (value: unknown): unknown => {
  if (value === undefined || value === null || value === "") return undefined;
  return Number(value);
};

// Convert "true"/"false" strings into booleans before schema validation.
const toBoolean = (value: unknown): unknown => {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "boolean") return value;
  const text = String(value).trim().toLowerCase();
  if (text === "true" || text === "1") return true;
  if (text === "false" || text === "0") return false;
  return value;
};

// Minimal URL check that works with any scheme (http, https, mongodb, mongodb+srv).
const isUrl = (value: string): boolean => {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
};
// MongoDB standard connection strings may list several comma-separated hosts.
// WHATWG URL rejects that form even though the MongoDB driver accepts it.
const MONGO_SCHEME = /^mongodb(\+srv)?:\/\//i;
const INVALID_MONGO_CHARACTERS = /[\s"'<>]/;
const MONGO_HOST_ENTRY = /^(\[[0-9a-fA-F:]+\]|[^:\s\[\]]+)(?::(\d{1,5}))?$/;

/** Lowercase hosts of a MongoDB URI, or [] when it is malformed. */
export const mongoConnectionHosts = (value: string): string[] => {
  if (!MONGO_SCHEME.test(value) || INVALID_MONGO_CHARACTERS.test(value)) return [];
  const authority = value.slice(value.indexOf("://") + 3).split(/[/?]/, 1)[0] ?? "";
  const hostSection = authority.slice(authority.lastIndexOf("@") + 1);
  if (hostSection.length === 0) return [];
  const hosts: string[] = [];
  for (const entry of hostSection.split(",")) {
    const match = MONGO_HOST_ENTRY.exec(entry);
    if (!match) return [];
    const host = (match[1] ?? "").replace(/^\[|\]$/g, "").toLowerCase();
    const port = match[2];
    if (host.length === 0) return [];
    if (port !== undefined && (Number(port) < 1 || Number(port) > 65535)) return [];
    hosts.push(host);
  }
  return hosts;
};

export const isMongoConnectionString = (value: string): boolean =>
  mongoConnectionHosts(value).length > 0;

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.number().int().positive().default(4000),
  // Optional bind address. Unset means every interface (Render-compatible).
  API_HOST: z.string().min(1).optional(),
  API_URL: z
    .string()
    .refine(isUrl, "API_URL must be a valid URL")
    .default("http://localhost:4000"),
  WEB_URL: z
    .string()
    .refine(isUrl, "WEB_URL must be a valid URL")
    .default("http://localhost:3000"),
  CORS_ORIGIN: z
    .string()
    .refine(isUrl, "CORS_ORIGIN must be a valid URL")
    .optional(),
  // Reverse-proxy trust. Leave empty unless a proxy is actually in front of
  // the API. Use a hop count (for example "1") or explicit IP/CIDR ranges.
  // "true" is intentionally not documented: never trust arbitrary headers.
  TRUST_PROXY: z.string().optional(),
  RATE_LIMIT_ENABLED: z.boolean().default(true),
  LOGIN_RATE_LIMIT_WINDOW_MS: z.number().int().positive().default(900_000),
  LOGIN_RATE_LIMIT_MAX: z.number().int().positive().default(20),
  REFRESH_RATE_LIMIT_WINDOW_MS: z.number().int().positive().default(900_000),
  REFRESH_RATE_LIMIT_MAX: z.number().int().positive().default(120),
  EMAIL_RATE_LIMIT_WINDOW_MS: z.number().int().positive().default(3_600_000),
  EMAIL_RATE_LIMIT_MAX: z.number().int().positive().default(10),
  PUBLIC_RATE_LIMIT_WINDOW_MS: z.number().int().positive().default(900_000),
  PUBLIC_RATE_LIMIT_MAX: z.number().int().positive().default(60),
  PASSWORD_RESET_RATE_LIMIT_WINDOW_MS: z.number().int().positive().default(900_000),
  PASSWORD_RESET_RATE_LIMIT_MAX: z.number().int().positive().default(5),
  MONGODB_URI: z
    .string()
    .refine(
      isMongoConnectionString,
      "MONGODB_URI must be a valid mongodb:// or mongodb+srv:// connection string",
    )
    .default("mongodb://localhost:27017/customer_crm"),
  REDIS_HOST: z.string().min(1, "REDIS_HOST must not be empty").default("localhost"),
  REDIS_PORT: z.number().int().positive().default(6379),
  REDIS_URL: z
    .string()
    .refine(isUrl, "REDIS_URL must be a valid URL")
    .refine(
      (value) => value.startsWith("redis://") || value.startsWith("rediss://"),
      "REDIS_URL must start with redis:// or rediss://",
    )
    .optional(),
  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must be at least 32 characters long")
    .refine(
      (value) => value !== EXAMPLE_JWT_SECRET,
      "JWT_SECRET must not be the example placeholder value",
    ),
  // Optional: email settings are only needed when a tenant configures email.
  EMAIL_ENCRYPTION_KEY: z.string().min(16, "EMAIL_ENCRYPTION_KEY is too short").optional(),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  GOOGLE_REDIRECT_URI: z.string().refine(isUrl, "GOOGLE_REDIRECT_URI must be a valid URL").optional(),
  GOOGLE_OAUTH_STATE_SECRET: z
    .string()
    .min(32, "GOOGLE_OAUTH_STATE_SECRET must be at least 32 characters long")
    .optional(),
  // Email delivery. SMTP values are optional, but a partial configuration is
  // rejected: once any SMTP value is set, the required ones must be present.
  EMAIL_PROVIDER: z.enum(["smtp", "google"]).default("smtp"),
  EMAIL_DIRECT_DELIVERY: z.boolean().default(false),
  SMTP_HOST: z.string().min(1, "SMTP_HOST must not be empty").optional(),
  SMTP_PORT: z.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z.boolean().default(false),
  SMTP_REQUIRE_TLS: z.boolean().default(true),
  SMTP_USER: z.string().min(1, "SMTP_USER must not be empty").optional(),
  SMTP_PASSWORD: z.string().min(1, "SMTP_PASSWORD must not be empty").optional(),
  SMTP_FROM_EMAIL: z
    .string()
    .refine((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), "SMTP_FROM_EMAIL must be a valid email address")
    .optional(),
  SMTP_FROM_NAME: z.string().min(1).max(120).optional(),
  SMTP_CONNECTION_TIMEOUT: z.number().int().positive().default(15000),
  SMTP_GREETING_TIMEOUT: z.number().int().positive().default(15000),
  SMTP_SOCKET_TIMEOUT: z.number().int().positive().default(30000),
}).superRefine((value, ctx) => {
  const smtpConfigured = [
    value.SMTP_HOST,
    value.SMTP_USER,
    value.SMTP_PASSWORD,
    value.SMTP_FROM_EMAIL,
  ].some((entry) => entry !== undefined);
  if (smtpConfigured) {

  const required: Array<[keyof typeof value, string]> = [
    ["SMTP_HOST", "SMTP_HOST is required when SMTP is configured"],
    ["SMTP_USER", "SMTP_USER is required when SMTP is configured"],
    ["SMTP_PASSWORD", "SMTP_PASSWORD is required when SMTP is configured"],
    ["SMTP_FROM_EMAIL", "SMTP_FROM_EMAIL is required when SMTP is configured"],
  ];
  for (const [field, message] of required) {
    if (value[field] === undefined) {
      ctx.addIssue({ code: "custom", path: [field], message });
    }
  }
  }

  if (value.NODE_ENV === "production") {
    const isLocalUrl = (url: string): boolean => {
      try {
        const host = new URL(url).hostname.toLowerCase();
        return host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".localhost");
      } catch {
        return false;
      }
    };
    const isLocalHostName = (host: string): boolean => {
      const normalized = host.trim().toLowerCase();
      return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "::1";
    };
    const requirePublicUrl = (field: "API_URL" | "WEB_URL" | "CORS_ORIGIN", url: string | undefined): void => {
      if (url === undefined) {
        ctx.addIssue({ code: "custom", path: [field], message: field + " is required in production" });
      } else if (isLocalUrl(url)) {
        ctx.addIssue({ code: "custom", path: [field], message: field + " must not point to localhost in production" });
      }
    };

    requirePublicUrl("API_URL", value.API_URL);
    requirePublicUrl("WEB_URL", value.WEB_URL);
    requirePublicUrl("CORS_ORIGIN", value.CORS_ORIGIN);

    const mongoHosts = mongoConnectionHosts(value.MONGODB_URI);
    if (mongoHosts.length === 0 || mongoHosts.some((host) => isLocalHostName(host))) {
      ctx.addIssue({ code: "custom", path: ["MONGODB_URI"], message: "MONGODB_URI must not point to localhost in production" });
    }
    if (value.REDIS_URL !== undefined ? isLocalUrl(value.REDIS_URL) : isLocalHostName(value.REDIS_HOST)) {
      ctx.addIssue({ code: "custom", path: [value.REDIS_URL === undefined ? "REDIS_HOST" : "REDIS_URL"], message: "Redis must not point to localhost in production" });
    }
    if (value.TRUST_PROXY === undefined) {
      ctx.addIssue({ code: "custom", path: ["TRUST_PROXY"], message: "TRUST_PROXY is required in production (for example 1 behind Render)" });
    } else if (value.TRUST_PROXY === "true") {
      ctx.addIssue({ code: "custom", path: ["TRUST_PROXY"], message: "TRUST_PROXY must not be true; use a hop count or IP/CIDR" });
    }
    if (value.EMAIL_DIRECT_DELIVERY) {
      ctx.addIssue({ code: "custom", path: ["EMAIL_DIRECT_DELIVERY"], message: "EMAIL_DIRECT_DELIVERY must be false in production" });
    }
    if (value.EMAIL_ENCRYPTION_KEY === undefined) {
      ctx.addIssue({ code: "custom", path: ["EMAIL_ENCRYPTION_KEY"], message: "EMAIL_ENCRYPTION_KEY is required in production" });
    }
    const googleFields = [value.GOOGLE_CLIENT_ID, value.GOOGLE_CLIENT_SECRET, value.GOOGLE_REDIRECT_URI];
    const googleConfigured = googleFields.filter((entry) => entry !== undefined).length;
    if (googleConfigured > 0 && googleConfigured < googleFields.length) {
      ctx.addIssue({ code: "custom", path: ["GOOGLE_CLIENT_ID"], message: "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI must be set together" });
    }
  }
});

export type Environment = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined>): Environment {
  const prepared = {
    ...source,
    API_PORT: toNumber(source.API_PORT || source.PORT),
    REDIS_PORT: toNumber(source.REDIS_PORT),
    SMTP_PORT: toNumber(source.SMTP_PORT),
    SMTP_SECURE: toBoolean(source.SMTP_SECURE),
    SMTP_REQUIRE_TLS: toBoolean(source.SMTP_REQUIRE_TLS),
    SMTP_CONNECTION_TIMEOUT: toNumber(source.SMTP_CONNECTION_TIMEOUT),
    SMTP_GREETING_TIMEOUT: toNumber(source.SMTP_GREETING_TIMEOUT),
    SMTP_SOCKET_TIMEOUT: toNumber(source.SMTP_SOCKET_TIMEOUT),
    RATE_LIMIT_ENABLED: toBoolean(source.RATE_LIMIT_ENABLED),
    EMAIL_DIRECT_DELIVERY: toBoolean(source.EMAIL_DIRECT_DELIVERY),
    LOGIN_RATE_LIMIT_WINDOW_MS: toNumber(source.LOGIN_RATE_LIMIT_WINDOW_MS),
    LOGIN_RATE_LIMIT_MAX: toNumber(source.LOGIN_RATE_LIMIT_MAX),
    REFRESH_RATE_LIMIT_WINDOW_MS: toNumber(source.REFRESH_RATE_LIMIT_WINDOW_MS),
    REFRESH_RATE_LIMIT_MAX: toNumber(source.REFRESH_RATE_LIMIT_MAX),
    EMAIL_RATE_LIMIT_WINDOW_MS: toNumber(source.EMAIL_RATE_LIMIT_WINDOW_MS),
    EMAIL_RATE_LIMIT_MAX: toNumber(source.EMAIL_RATE_LIMIT_MAX),
    PUBLIC_RATE_LIMIT_WINDOW_MS: toNumber(source.PUBLIC_RATE_LIMIT_WINDOW_MS),
    PUBLIC_RATE_LIMIT_MAX: toNumber(source.PUBLIC_RATE_LIMIT_MAX),
    PASSWORD_RESET_RATE_LIMIT_WINDOW_MS: toNumber(source.PASSWORD_RESET_RATE_LIMIT_WINDOW_MS),
    PASSWORD_RESET_RATE_LIMIT_MAX: toNumber(source.PASSWORD_RESET_RATE_LIMIT_MAX),
  };

  const result = envSchema.safeParse(prepared);

  if (!result.success) {
    // Report variable names only. Never include the supplied values.
    const invalidNames = [
      ...new Set(result.error.issues.map((issue) => issue.path.join(".") || "(root)")),
    ];
    throw new Error(`Invalid environment configuration: ${invalidNames.join(", ")}`);
  }

  return result.data;
}



