import { Worker, type Processor } from "bullmq";
import type { Redis } from "ioredis";
import type { Logger } from "@crm/logger";
import type { QueueName } from "./queues.js";

export interface CreateWorkerOptions {
  queueName: QueueName;
  processor: Processor;
  /** Dedicated connection: a worker blocks while it waits for jobs. */
  connection: Redis;
  logger: Logger;
  concurrency?: number;
}

/**
 * Create a worker with consistent error and failed-job handling.
 * Job payloads are never logged, so customer data cannot leak through logs.
 */
export function createWorker({
  queueName,
  processor,
  connection,
  logger,
  concurrency = 1,
}: CreateWorkerOptions): Worker {
  const worker = new Worker(queueName, processor, { connection, concurrency });

  worker.on("error", (error) => {
    logger.error({ err: error, queue: queueName }, "Worker error");
  });
  worker.on("failed", (job, error) => {
    logger.error(
      { queue: queueName, jobId: job?.id, attemptsMade: job?.attemptsMade, err: error },
      "Job failed",
    );
  });
  worker.on("completed", (job) => {
    logger.info({ queue: queueName, jobId: job.id }, "Job completed");
  });

  return worker;
}
