import { Redis } from "ioredis";
import type { Environment } from "@crm/config";
import type { Logger } from "@crm/logger";

/**
 * A single reusable Redis connection for the worker process.
 *
 * BullMQ requires maxRetriesPerRequest to be null on connections used by
 * blocking commands, so the same setting is used here for every connection.
 */
export interface CreateRedisConnectionOptions {
  env: Pick<Environment, "REDIS_HOST" | "REDIS_PORT" | "REDIS_URL">;
  logger: Logger;
  /** Human-readable connection name shown by Redis clients. Never a secret. */
  name?: string;
}

export function createRedisConnection({
  env,
  logger,
  name = "worker",
}: CreateRedisConnectionOptions): Redis {
  const connection = env.REDIS_URL
    ? new Redis(env.REDIS_URL, {
        connectionName: name,
        maxRetriesPerRequest: null,
      })
    : new Redis({
        host: env.REDIS_HOST,
        port: env.REDIS_PORT,
        connectionName: name,
        maxRetriesPerRequest: null,
      });

  connection.on("error", (error: Error) => {
    logger.error({ err: error }, "Redis connection error");
  });
  connection.on("ready", () => {
    logger.info("Redis connection ready");
  });
  connection.on("close", () => {
    logger.warn("Redis connection closed");
  });

  return connection;
}

export async function closeRedisConnection(connection: Redis): Promise<void> {
  if (connection.status === "end") return;

  try {
    await connection.quit();
  } catch {
    // quit() needs a live server; force the socket closed when it is gone.
    connection.disconnect();
  }
}
