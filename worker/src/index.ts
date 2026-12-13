import path from "node:path";
import { loadEnv } from "@crm/config";
import { createLogger } from "@crm/logger";
import { closeRedisConnection, createRedisConnection } from "./connection.js";
import { checkRedisHealth } from "./health.js";
import { closeQueues, createQueues, QUEUE_NAMES } from "./queues.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

// Load the repository env file when it exists. Real environment variables win.
const loadEnvironmentFile = (): void => {
  try {
    process.loadEnvFile(path.resolve(import.meta.dirname, "../..", "backend", ".env"));
  } catch {
    // No env file: configuration comes from the process environment.
  }
};

async function main(): Promise<void> {
  loadEnvironmentFile();

  // Invalid or incomplete configuration stops the process here.
  const env = loadEnv(process.env);
  const logger = createLogger({ service: "worker" });

  // One reusable connection for every queue. No HTTP server here.
  const connection = createRedisConnection({ env, logger, name: "worker-queues" });
  const queues = createQueues(connection);

  const healthy = await checkRedisHealth(connection, logger);
  if (!healthy) {
    logger.error("Redis unavailable, background worker cannot start");
    await closeQueues(queues).catch(() => undefined);
    await closeRedisConnection(connection).catch(() => undefined);
    process.exitCode = 1;
    return;
  }

  logger.info(
    { queues: Object.values(QUEUE_NAMES) },
    "Background worker foundation started; no job processors registered yet",
  );

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Shutting down background worker");

    // Never hang forever on open connections.
    const forceExit = setTimeout(() => {
      logger.error("Shutdown timed out, exiting");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    void closeQueues(queues)
      .catch((error: unknown) => logger.error({ err: error }, "Failed to close queues"))
      .then(() => closeRedisConnection(connection))
      .catch((error: unknown) =>
        logger.error({ err: error }, "Failed to close Redis connection"),
      )
      .finally(() => {
        clearTimeout(forceExit);
        process.exit(0);
      });
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown startup error";
  console.error(`Worker failed to start: ${message}`);
  process.exit(1);
});
