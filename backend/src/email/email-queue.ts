import { createHash } from "node:crypto";
import type { EventEmitter } from "node:events";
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
  /** The worker loop is ready, running and not paused. */
  isWorkerReady: () => boolean;
  close: () => Promise<void>;
}

export interface WorkerReadinessSource {
  isRunning(): boolean;
  isPaused(): boolean;
}

export interface WorkerReadinessTracker {
  markReady: () => void;
  markUnavailable: () => void;
  /** Terminal: shutdown must never be overwritten by a later event. */
  markStopped: () => void;
  isReady: () => boolean;
}

/**
 * Tracks BullMQ Worker readiness from lifecycle events.
 *
 * Never awaits waitUntilReady(): it can hang while Redis reconnects, which
 * would stall the readiness endpoint. A paused or stopped worker is not ready.
 * Ordinary job failures are not worker failures and do not affect this flag.
 */
export function createWorkerReadinessTracker(
  worker: WorkerReadinessSource,
): WorkerReadinessTracker {
  let trackedReady = false;
  let stopped = false;
  return {
    markReady: () => {
      if (!stopped) trackedReady = true;
    },
    markUnavailable: () => {
      trackedReady = false;
    },
    markStopped: () => {
      stopped = true;
      trackedReady = false;
    },
    isReady: () => !stopped && trackedReady && worker.isRunning() && !worker.isPaused(),
  };
}

/**
 * Wire worker lifecycle events into the tracker.
 *
 * BullMQ 6.7.14 emits ready only once, from the Worker constructor. The
 * Worker's own blocking connection emits ready again after every reconnect,
 * so that event is used only to recover from an earlier error: it can never
 * mark readiness before the worker's own first ready. Shutdown is terminal.
 */
export function bindWorkerReadiness(
  readiness: WorkerReadinessTracker,
  worker: EventEmitter,
  connection: EventEmitter,
): void {
  let errored = false;

  worker.on("ready", () => {
    errored = false;
    readiness.markReady();
  });
  worker.on("error", () => {
    errored = true;
    readiness.markUnavailable();
  });
  worker.on("closing", () => readiness.markStopped());
  worker.on("closed", () => readiness.markStopped());

  connection.on("ready", () => {
    if (!errored) return;
    errored = false;
    readiness.markReady();
  });
}

const PING_TIMEOUT_MS = 2_000;

/** A Redis probe that can never leave /api/ready hanging. */
export async function pingWithTimeout(
  connection: { ping: () => Promise<string> },
  timeoutMs: number = PING_TIMEOUT_MS,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      connection.ping(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Redis PING timed out")), timeoutMs);
        timer.unref?.();
      }),
    ]);
    return result === "PONG";
  } catch {
    return false;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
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

  let queue: Queue<EmailDeliveryJob> | null = null;
  let workerConnection: Redis | null = null;
  let worker: Worker<EmailDeliveryJob>;
  try {
    queue = new Queue<EmailDeliveryJob>(EMAIL_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: "exponential", delay: 5_000 },
        removeOnComplete: { age: 60 * 60, count: 1_000 },
        removeOnFail: { age: 24 * 60 * 60 },
      },
    });

    // A worker needs its own blocking connection.
    workerConnection = connection.duplicate();
    worker = new Worker<EmailDeliveryJob>(
      EMAIL_QUEUE_NAME,
      async (job) => {
        await deliver(job.data);
      },
      { connection: workerConnection, concurrency: 2 },
    );
  } catch {
    // Keep the API up: readiness reports the queue down instead of crashing.
    logger.warn("Email queue could not start; email delivery is unavailable");
    await queue?.close().catch(() => undefined);
    workerConnection?.disconnect();
    connection.disconnect();
    return null;
  }
  if (!queue || !workerConnection) return null;

  // BullMQ 6.7.14 emits ready, closing and closed. Ordinary job failures
  // ("failed") are not worker outages and must not flip this flag.
  const readiness = createWorkerReadinessTracker(worker);
  // Recovery must follow the Worker's blocking connection, not the main
  // Queue connection: the Worker owns a duplicated ioredis client.
  bindWorkerReadiness(readiness, worker, workerConnection);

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

  const activeQueue = queue;
  const activeWorkerConnection = workerConnection;
  return {
    enqueue: async (job) => {
      const jobId = emailJobId(job.dedupeKey);
      await activeQueue.add(EMAIL_JOB_NAME, job, jobId === undefined ? {} : { jobId });
    },
    ping: () => pingWithTimeout(connection),
    isWorkerReady: () => readiness.isReady(),
    close: async () => {
      // Readiness must never look healthy once shutdown has started.
      readiness.markStopped();
      await worker.close();
      await activeQueue.close();
      await activeWorkerConnection.quit().catch(() => activeWorkerConnection.disconnect());
      await connection.quit().catch(() => connection.disconnect());
    },
  };
}

/** Readiness = Redis reachable AND the worker loop is usable. */
export async function emailQueueReady(queue: EmailQueue | null): Promise<boolean> {
  if (queue === null) return false;
  if (!(await queue.ping())) return false;
  return queue.isWorkerReady();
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