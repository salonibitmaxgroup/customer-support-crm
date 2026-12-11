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
import { createPlatformRouter } from "./routes/platform.routes.js";
import { createTicketRouter } from "./routes/ticket.routes.js";

export interface AppOptions {
  jwtSecret: string;
  logger: Logger;
  /** Express "trust proxy" value. Undefined means no proxy is trusted. */
  trustProxy?: number | string | boolean;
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
    next();
  });

  // Parse JSON bodies with a bounded size.
  app.use(express.json({ limit: "1mb" }));

  const limiters = createRateLimiters(rateLimits);

  // Sensitive, unauthenticated or expensive routes only.
  app.use("/api/auth/login", limiters.login);
  app.use("/api/auth/refresh", limiters.refresh);
  app.use("/api/email/test-connection", limiters.email);
  app.use("/api/email/test", limiters.email);
  app.use("/api/email/google/callback", limiters.public);
  app.use("/api/admin/mailboxes/test", limiters.email);

  app.use("/api", createHealthRouter());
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

  // Unknown routes return JSON, not Express HTML.
  app.use(notFoundHandler);

  // The error handler must be registered last.
  app.use(errorHandler(logger));

  return app;
}
