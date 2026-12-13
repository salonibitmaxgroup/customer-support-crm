import type { Redis } from "ioredis";
import type { Logger } from "@crm/logger";

const HEALTH_TIMEOUT_MS = 5_000;

/**
 * Ping Redis with a bounded wait so startup cannot hang forever when the
 * server is unreachable.
 */
export async function checkRedisHealth(connection: Redis, logger: Logger): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;

  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error("Redis health check timed out")),
        HEALTH_TIMEOUT_MS,
      );
      timer.unref();
    });

    const response = await Promise.race([connection.ping(), timeout]);
    return response === "PONG";
  } catch (error) {
    logger.error({ err: error }, "Redis health check failed");
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
