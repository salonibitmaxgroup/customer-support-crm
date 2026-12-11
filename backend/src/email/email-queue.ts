import { createHash } from "node:crypto";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "@crm/logger";
import type { EmailDeliveryJob } from "./delivery.service.js";

/** Same queue name as the worker package: one email pipeline, not two. */
export const EMAIL_QUEUE_NAME = "email-processing";
export const EMAIL_JOB_NAME = "send-email";

export interface EmailQueueSettings {
  host: string;
  port: number;
  url?: string;
}

export interface EmailQueue {
  enqueue: (job: EmailDeliveryJob) => Promise<void>;
  close: () => Promise<void>;
}

/** Stable BullMQ job id, so a retried business action cannot duplicate mail. */
export function emailJobId(dedupeKey: string | undefined): string | undefined {
  if (dedupeKey === undefined) return undefined;
  return "email-" + createHash("sha256").update(dedupeKey).digest("hex").slice(0, 32);
}

/**
 * Start a durable BullMQ email pipeline inside the API process. The processor
 * reuses the existing email delivery handler and provider services.
 *
 * Returns null when Redis is unavailable; the caller then keeps direct
 * delivery instead of silently dropping the message.
 */
export async function startEmailQueue(options: {
  redis: EmailQueueSettings;
  logger: Logger;
  deliver: (job: EmailDeliveryJob) => Promise<void>;
}): Promise<EmailQueue | null> {
  const { redis, logger, deliver } = options;
  const connectionOptions = {
    maxRetriesPerRequest: null,
    enableOfflineQueue: false,
    lazyConnect: true,
  } as const;

  const connection = redis.url
    ? new Redis(redis.url, connectionOptions)
    : new Redis({ host: redis.host, port: redis.port, ...connectionOptions });

  connection.on("error", (error: Error) => {
    logger.error({ err: error }, "Email queue Redis connection error");
  });

  try {
    await connection.connect();
    await connection.ping();
  } catch (error) {
    logger.warn(
      { err: error },
      "Redis unavailable; email delivery runs in-process without a durable queue",
    );
    connection.disconnect();
    return null;
  }

  const queue = new Queue<EmailDeliveryJob>(EMAIL_QUEUE_NAME, {
    connection,
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: { age: 60 * 60, count: 1_000 },
      removeOnFail: { age: 24 * 60 * 60 },
    },
  });

  // A worker needs its own blocking connection.
  const workerConnection = connection.duplicate();
  const worker = new Worker<EmailDeliveryJob>(
    EMAIL_QUEUE_NAME,
    async (job) => {
      await deliver(job.data);
    },
    { connection: workerConnection, concurrency: 2 },
  );

  worker.on("completed", (job) => {
    logger.info({ jobId: job.id }, "Email job completed");
  });
  worker.on("failed", (job, error) => {
    logger.error(
      { jobId: job?.id, attemptsMade: job?.attemptsMade, err: error },
      "Email job failed",
    );
  });
  worker.on("error", (error) => {
    logger.error({ err: error }, "Email worker error");
  });

  return {
    enqueue: async (job) => {
      const jobId = emailJobId(job.dedupeKey);
      await queue.add(EMAIL_JOB_NAME, job, jobId === undefined ? {} : { jobId });
    },
    close: async () => {
      await worker.close();
      await queue.close();
      await workerConnection.quit().catch(() => workerConnection.disconnect());
      await connection.quit().catch(() => connection.disconnect());
    },
  };
}