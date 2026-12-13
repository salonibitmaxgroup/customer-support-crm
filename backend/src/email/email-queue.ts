import { createHash } from "node:crypto";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "@crm/logger";
import { EmailServiceUnavailableError, type EmailDeliveryJob } from "./delivery.service.js";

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
  /** Bounded Redis liveness probe for readiness checks. */
  ping: () => Promise<boolean>;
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
    ping: async () => {
      try {
        await connection.ping();
        return true;
      } catch {
        return false;
      }
    },
    close: async () => {
      await worker.close();
      await queue.close();
      await workerConnection.quit().catch(() => workerConnection.disconnect());
      await connection.quit().catch(() => connection.disconnect());
    },
  };
}

export interface DirectDeliveryOptions {
  deliver: (job: EmailDeliveryJob) => Promise<void>;
  /** Called after a successful direct send, for a clearly visible log line. */
  onDelivered?: (job: EmailDeliveryJob) => void;
}

/**
 * Direct SMTP is an explicit development-only mode. Production always uses
 * BullMQ, even if the flag is set by mistake.
 */
export function resolveDirectDeliveryMode(options: {
  nodeEnv: string | undefined;
  directDelivery: boolean | undefined;
}): boolean {
  return options.directDelivery === true && options.nodeEnv !== "production";
}

/**
 * The only bridge from notifications to delivery. When the queue is not
 * connected it fails loudly unless the caller explicitly enabled the
 * development-only direct delivery mode.
 */
export function createEmailDeliveryHandler(
  queue: EmailQueue | null,
  directDelivery?: DirectDeliveryOptions,
): (job: EmailDeliveryJob) => Promise<void> {
  const deliveredKeys = new Set<string>();
  return async (job) => {
    if (queue) {
      await queue.enqueue(job);
      return;
    }
    if (!directDelivery) throw new EmailServiceUnavailableError();

    const key = job.dedupeKey;
    if (key !== undefined && deliveredKeys.has(key)) return;
    if (key !== undefined) {
      deliveredKeys.add(key);
      if (deliveredKeys.size > 1000) {
        const oldest = deliveredKeys.values().next().value;
        if (oldest !== undefined) deliveredKeys.delete(oldest);
      }
    }

    try {
      await directDelivery.deliver(job);
    } catch (error) {
      // A failed send must not block a retry with the same key.
      if (key !== undefined) deliveredKeys.delete(key);
      throw error;
    }
    directDelivery.onDelivered?.(job);
  };
}