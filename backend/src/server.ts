import type { Server } from "node:http";
import { loadEnv } from "@crm/config";
import { connectDatabase, disconnectDatabase, isDatabaseConnected } from "@crm/database";
import { createLogger } from "@crm/logger";
import { createApp, parseTrustProxy } from "./app.js";
import { loadEnvironment } from "./lib/load-env.js";
import { setEmailDeliveryHandler, type EmailDeliveryJob } from "./email/delivery.service.js";
import { createEmailDeliveryHandler, emailQueueReady, resolveDirectDeliveryMode, startEmailQueue } from "./email/email-queue.js";
import { getEmailSettingsEnvironment } from "./email/email-environment.js";
import { createEmailProvider } from "./email/provider-factory.js";
import { createRealtimeServer } from "./realtime/realtime-server.js";
import { registerSocketAuth } from "./realtime/socket-auth.js";
import { registerSocketSubscriptions } from "./realtime/socket-subscriptions.js";
import { registerLiveChatHandlers } from "./realtime/livechat.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;
const DATABASE_RETRY_INITIAL_MS = 1_000;
const DATABASE_RETRY_MAX_MS = 15_000;

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const listen = (
  app: ReturnType<typeof createApp>,
  port: number,
  host?: string,
): Promise<Server> =>
  new Promise((resolve, reject) => {
    // No host means every interface (IPv4 and IPv6), which Render accepts.
    const server = host === undefined ? app.listen(port) : app.listen(port, host);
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

  // The HTTP server starts first, so liveness checks answer while MongoDB is
  // still connecting. Readiness (/api/ready) reports the real database state.
  let stopping = false;

  /**
   * Send one email. A missing provider is a failure, never a silent success:
   * the job must be retried or marked failed.
   */
  const deliverEmail = async (job: EmailDeliveryJob): Promise<{ messageId?: string }> => {
    const bundle = await createEmailProvider(getEmailSettingsEnvironment(), job.tenantId);
    if (!bundle) throw new Error("Email is not configured");
    const result = await bundle.provider.send(job.message);
    if (!result.ok) throw new Error(result.error ?? "Email delivery failed");
    return result.messageId === undefined ? {} : { messageId: result.messageId };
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
    deliver: async (job) => {
      await deliverEmail(job);
    },
  });

  // Redis is the only durable path. When it is unavailable the handler fails
  // loudly instead of bypassing the queue with a direct SMTP send.
  const directDeliveryEnabled = resolveDirectDeliveryMode({
    nodeEnv: env.NODE_ENV,
    directDelivery: env.EMAIL_DIRECT_DELIVERY,
  });
  if (env.EMAIL_DIRECT_DELIVERY && !directDeliveryEnabled) {
    logger.error(
      "EMAIL_DIRECT_DELIVERY is ignored in production: BullMQ is the only delivery path",
    );
  } else if (directDeliveryEnabled) {
    logger.warn(
      "Development direct email delivery is enabled: messages bypass BullMQ when Redis is unavailable",
    );
  }
  setEmailDeliveryHandler(
    createEmailDeliveryHandler(
      emailQueue,
      directDeliveryEnabled
        ? {
            deliver: async (job) => {
              await deliverEmail(job);
            },
            onDelivered: (job) => {
              logger.warn({ template: job.template }, "Email sent directly (development mode)");
            },
          }
        : undefined,
    ),
  );

  // The HTTP API and Socket.IO share one allow-list. Keeping them separate
  // let a stale CORS_ORIGIN block realtime while REST requests still worked.
  const corsOrigins = [env.WEB_URL, ...(env.CORS_ORIGIN === undefined ? [] : [env.CORS_ORIGIN])];

  const app = createApp({
    jwtSecret: env.JWT_SECRET,
    logger,
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    databaseReady: isDatabaseConnected,
    corsOrigins,
    isProduction: env.NODE_ENV === "production",
    ...(env.NODE_ENV === "production"
      ? {
          checkEmailQueue: (): Promise<boolean> => emailQueueReady(emailQueue),
        }
      : {}),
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
  const server = await listen(app, env.API_PORT, env.API_HOST);

  // Realtime shares the same HTTP server and the same verified identities.
  const io = createRealtimeServer(server, corsOrigins);
  registerSocketAuth(io, { jwtSecret: env.JWT_SECRET });
  registerSocketSubscriptions(io);
  // Live chat stays unavailable until the deployment index is verified.
  let liveChatAvailable = false;
  registerLiveChatHandlers(io, {
    isAvailable: () => liveChatAvailable,
    logError: (event, error) => logger.error({ err: error, event }, "Live chat event failed"),
  });

  logger.info(
    { port: env.API_PORT },
    "API server listening; connecting to MongoDB in the background",
  );

  // A slow or unavailable database must not stop the API process: keep
  // retrying with bounded backoff while /api/ready honestly reports 503.
  const connectDatabaseWithRetry = async (): Promise<void> => {
    let retryDelayMs = DATABASE_RETRY_INITIAL_MS;
    while (!stopping) {
      try {
        await connectDatabase(env.MONGODB_URI);

        // Never run live chat silently without the unique active-chat index.
        // A missing or invalid index logs an actionable error and leaves the
        // rest of the CRM fully available.
        const { LiveChatConversationModel, verifyActiveIndex } = await import("@crm/database");
        const { prepareLiveChatAvailability } = await import(
          "./realtime/livechat-availability.js"
        );
        liveChatAvailable = await prepareLiveChatAvailability({
          // Mongoose builds declared indexes lazily. On a fresh database the
          // index may still be in flight, so wait for it before verifying.
          initIndex: () => LiveChatConversationModel.init(),
          verifyIndex: verifyActiveIndex,
          onReady: () => logger.info("Live chat realtime ready"),
          onError: (message) => logger.error(message),
        });

        if (!stopping) logger.info("MongoDB connection established; API is ready");
        return;
      } catch (error) {
        if (stopping) return;
        const message = error instanceof Error ? error.message : "Unknown database error";
        logger.error({ retryInMs: retryDelayMs }, `Database unavailable: ${message}`);
        await wait(retryDelayMs);
        retryDelayMs = Math.min(retryDelayMs * 2, DATABASE_RETRY_MAX_MS);
      }
    }
  };
  void connectDatabaseWithRetry();

  const shutdown = (signal: NodeJS.Signals): void => {
    stopping = true;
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
