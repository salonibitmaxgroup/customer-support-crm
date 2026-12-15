import express, { type Express } from "express";
import type { Logger } from "@crm/logger";
import { errorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found.js";
import {
  createRateLimiters,
  DEFAULT_RATE_LIMIT_SETTINGS,
  type RateLimitSettings,
} from "./middleware/rate-limit.js";
import { createActivityRouter } from "./routes/activity.routes.js";
import { createAdminRouter } from "./routes/admin.routes.js";
import { createAgentRouter } from "./routes/agent.routes.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createCustomerRouter } from "./routes/customer.routes.js";
import { createEmailRouter } from "./routes/email.routes.js";
import { createHealthRouter } from "./routes/health.routes.js";
import { createLiveChatRouter } from "./routes/livechat.routes.js";
import { createPlatformRouter } from "./routes/platform.routes.js";
import { createTicketRouter } from "./routes/ticket.routes.js";

export interface AppOptions {
  jwtSecret: string;
  logger: Logger;
  /** Express "trust proxy" value. Undefined means no proxy is trusted. */
  trustProxy?: number | string | boolean;
  /** Optional live database probe. When set, data routes answer 503 until it is true. */
  databaseReady?: () => boolean;
  /** Optional queue probe for readiness. */
  checkEmailQueue?: () => Promise<boolean>;
  /** Browser origins allowed to call the API. Empty means no CORS headers. */
  corsOrigins?: string[];
  /** Adds HSTS and other HTTPS-only headers. */
  isProduction?: boolean;
  rateLimits?: RateLimitSettings;
}

/**
 * Parse TRUST_PROXY safely. A bare "true" is rejected because it would trust
 * any client-supplied X-Forwarded-For header.
 */
export function parseTrustProxy(value: string | undefined): number | string | boolean | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.toLowerCase() === "false") return undefined;
  if (trimmed.toLowerCase() === "true") return undefined;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  return trimmed;
}

/** Build the Express application without starting a server. */
export function createApp({
  jwtSecret,
  logger,
  trustProxy,
  databaseReady,
  checkEmailQueue,
  corsOrigins = [],
  isProduction = false,
  rateLimits = DEFAULT_RATE_LIMIT_SETTINGS,
}: AppOptions): Express {
  const app = express();

  // Do not advertise the framework.
  app.disable("x-powered-by");

  // Only trust forwarded IP headers when the deployment explicitly says so.
  if (trustProxy !== undefined) {
    app.set("trust proxy", trustProxy);
  }

  // Conservative headers for an API that returns JSON only.
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    if (isProduction) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  });

  // Restrict browser cross-origin access to the configured frontend origins.
  // The API uses Bearer tokens, never cookies, so credentials are not allowed.
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin !== undefined) {
      res.setHeader("Vary", "Origin");
      if (corsOrigins.includes(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
        res.setHeader(
          "Access-Control-Allow-Headers",
          "Authorization,Content-Type,X-Inbound-Email-Secret",
        );
        res.setHeader("Access-Control-Max-Age", "600");
      }
    }
    if (req.method === "OPTIONS") {
      if (origin !== undefined && !corsOrigins.includes(origin)) {
        res.status(403).json({
          error: { code: "CORS_FORBIDDEN", message: "Origin is not allowed" },
        });
        return;
      }
      res.status(204).end();
      return;
    }
    next();
  });

  // Parse JSON bodies with a bounded size.
  app.use(express.json({ limit: "1mb" }));

  // In-memory limits are per process. A multi-instance deployment needs a
  // shared store or an upstream gateway for consistent limits.
  const limiters = createRateLimiters(rateLimits);
  // express-rate-limit keeps counters in this process. Multiple API instances
  // need a shared store or an upstream gateway for consistent limits.

  // Sensitive, unauthenticated or expensive routes only.
  app.use("/api/auth/login", limiters.login);
  app.use("/api/auth/refresh", limiters.refresh);
  app.use("/api/email/test-connection", limiters.email);
  app.use("/api/email/test", limiters.email);
  app.use("/api/email/google/callback", limiters.public);
  app.use("/api/email/inbound", limiters.public);
  app.use("/api/admin/mailboxes/test", limiters.email);

  app.use("/api", createHealthRouter({ ...(checkEmailQueue === undefined ? {} : { checkEmailQueue }) }));

  // Liveness and readiness always answer. Every other API route needs MongoDB,
  // so report a clear 503 while the connection is still being established
  // instead of failing later with an opaque 500.
  if (databaseReady) {
    app.use("/api", (_req, res, next) => {
      if (databaseReady()) {
        next();
        return;
      }
      // The API is alive; only the database dependency is not ready yet.
      res.setHeader("Retry-After", "5");
      res.status(503).json({
        error: {
          code: "API_UNAVAILABLE",
          message: "The service is starting. Please try again in a moment.",
        },
      });
    });
  }

  app.use("/api/auth", createAuthRouter({ jwtSecret }));
  app.use("/api/tickets", createTicketRouter({ jwtSecret }));
  app.use("/api/customers", createCustomerRouter({ jwtSecret }));
  app.use("/api/agents", createAgentRouter({ jwtSecret }));
  app.use("/api/activities", createActivityRouter({ jwtSecret }));
  app.use(
    "/api/admin",
    createAdminRouter({ jwtSecret, passwordResetLimiter: limiters.passwordReset }),
  );
  app.use("/api/platform", createPlatformRouter({ jwtSecret }));
  app.use("/api/email", createEmailRouter({ jwtSecret }));
  app.use("/api/livechat", createLiveChatRouter({ jwtSecret }));

  // Unknown routes return JSON, not Express HTML.
  app.use(notFoundHandler);

  // The error handler must be registered last.
  app.use(errorHandler(logger));

  return app;
}
