import type { Server } from "node:http";
import { loadEnv } from "@crm/config";
import { connectDatabase, disconnectDatabase } from "@crm/database";
import { createLogger } from "@crm/logger";
import { createApp, parseTrustProxy } from "./app.js";
import { loadEnvironment } from "./lib/load-env.js";
import { setEmailDeliveryHandler, type EmailDeliveryJob } from "./email/delivery.service.js";
import { startEmailQueue } from "./email/email-queue.js";
import { getEmailSettingsEnvironment } from "./email/email-environment.js";
import { createEmailProvider } from "./email/provider-factory.js";
import { createRealtimeServer } from "./realtime/realtime-server.js";
import { registerSocketAuth } from "./realtime/socket-auth.js";
import { registerSocketSubscriptions } from "./realtime/socket-subscriptions.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

const listen = (app: ReturnType<typeof createApp>, port: number): Promise<Server> =>
  new Promise((resolve, reject) => {
    const server = app.listen(port);
    server.once("listening", () => resolve(server));
    server.once("error", reject);
  });

async function main(): Promise<void> {
  // Repository environment file, resolved from this file's location. Values
  // already set in the shell are never overwritten.
  loadEnvironment();

  // Invalid or incomplete configuration stops the process here.
  const env = loadEnv(process.env);
  const logger = createLogger({ service: "api" });

  // Never accept requests before the database is ready.
  await connectDatabase(env.MONGODB_URI);

  // Bounded in-process idempotency cache for the direct-delivery fallback.
  const deliveredEmailKeys = new Set<string>();
  const deliverEmail = async (job: EmailDeliveryJob): Promise<void> => {
    const key = job.dedupeKey;
    if (key !== undefined) {
      if (deliveredEmailKeys.has(key)) return;
      deliveredEmailKeys.add(key);
      if (deliveredEmailKeys.size > 1000) {
        const oldest = deliveredEmailKeys.values().next().value;
        if (oldest !== undefined) deliveredEmailKeys.delete(oldest);
      }
    }
    try {
      const bundle = await createEmailProvider(getEmailSettingsEnvironment(), job.tenantId);
      if (!bundle) {
        logger.error({ tenantId: job.tenantId }, "Email skipped: email is not configured");
        return;
      }
      const result = await bundle.provider.send(job.message);
      if (!result.ok) {
        logger.error({ tenantId: job.tenantId, template: job.template }, "Email delivery failed");
        throw new Error(result.error ?? "Email delivery failed");
      }
    } catch (error) {
      // A failed delivery must not block a retry with the same key.
      if (key !== undefined) deliveredEmailKeys.delete(key);
      throw error;
    }
  };

  // Durable BullMQ delivery when Redis is available. The queue reuses the same
  // provider and template services; it is not a second email system.
  const emailQueue = await startEmailQueue({
    redis: {
      host: env.REDIS_HOST,
      port: env.REDIS_PORT,
      ...(env.REDIS_URL === undefined ? {} : { url: env.REDIS_URL }),
    },
    logger,
    deliver: deliverEmail,
  });

  setEmailDeliveryHandler(async (job) => {
    if (emailQueue) {
      try {
        await emailQueue.enqueue(job);
        return;
      } catch (error) {
        // Never silently discard: fall back to direct delivery for this job.
        logger.error(
          { err: error, tenantId: job.tenantId },
          "Email queue unavailable; delivering directly",
        );
      }
    }
    await deliverEmail(job);
  });

  const app = createApp({
    jwtSecret: env.JWT_SECRET,
    logger,
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    rateLimits: {
      enabled: env.RATE_LIMIT_ENABLED,
      login: { windowMs: env.LOGIN_RATE_LIMIT_WINDOW_MS, max: env.LOGIN_RATE_LIMIT_MAX },
      refresh: { windowMs: env.REFRESH_RATE_LIMIT_WINDOW_MS, max: env.REFRESH_RATE_LIMIT_MAX },
      email: { windowMs: env.EMAIL_RATE_LIMIT_WINDOW_MS, max: env.EMAIL_RATE_LIMIT_MAX },
      public: { windowMs: env.PUBLIC_RATE_LIMIT_WINDOW_MS, max: env.PUBLIC_RATE_LIMIT_MAX },
      passwordReset: {
        windowMs: env.PASSWORD_RESET_RATE_LIMIT_WINDOW_MS,
        max: env.PASSWORD_RESET_RATE_LIMIT_MAX,
      },
    },
  });
  const server = await listen(app, env.API_PORT);

  // Realtime shares the same HTTP server and the same verified identities.
  const io = createRealtimeServer(server, env.CORS_ORIGIN ?? env.WEB_URL);
  registerSocketAuth(io, { jwtSecret: env.JWT_SECRET });
  registerSocketSubscriptions(io);

  logger.info({ port: env.API_PORT }, "API server listening");

  const shutdown = (signal: NodeJS.Signals): void => {
    logger.info({ signal }, "Shutting down API server");

    // Never hang forever on open connections.
    const forceExit = setTimeout(() => {
      logger.error("Shutdown timed out, exiting");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    // Close realtime connections first, otherwise the server never closes.
    io.disconnectSockets(true);

    void (emailQueue?.close() ?? Promise.resolve())
      .catch((error: unknown) => logger.error({ err: error }, "Failed to close email queue"))
      .finally(() => {
        server.close(() => {
          void disconnectDatabase()
            .catch(() => undefined)
            .finally(() => {
              clearTimeout(forceExit);
              process.exit(0);
            });
        });
      });
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch(async (error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown startup error";
  console.error(`API failed to start: ${message}`);
  await disconnectDatabase().catch(() => undefined);
  process.exit(1);
});

