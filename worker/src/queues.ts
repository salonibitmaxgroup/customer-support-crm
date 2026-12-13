import { Queue, type JobsOptions } from "bullmq";
import type { Redis } from "ioredis";

/**
 * Queue names shared by producers (the API) and consumers (workers).
 * The queues exist; business processors are added later.
 */
export const QUEUE_NAMES = {
  ticketAssignment: "ticket-assignment",
  emailProcessing: "email-processing",
  notifications: "notifications",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export type Queues = Record<QueueName, Queue>;

/**
 * Retry only transient failures. Backoff grows exponentially and jobs are
 * removed eventually so Redis does not grow without bound.
 */
export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 5_000 },
  removeOnComplete: { age: 60 * 60, count: 1_000 },
  removeOnFail: { age: 24 * 60 * 60 },
};

/**
 * All queues share one Redis connection. Workers must use a separate
 * connection because their blocking commands would stall the queues.
 */
export function createQueues(connection: Redis): Queues {
  const options = { connection, defaultJobOptions: DEFAULT_JOB_OPTIONS };

  return {
    [QUEUE_NAMES.ticketAssignment]: new Queue(QUEUE_NAMES.ticketAssignment, options),
    [QUEUE_NAMES.emailProcessing]: new Queue(QUEUE_NAMES.emailProcessing, options),
    [QUEUE_NAMES.notifications]: new Queue(QUEUE_NAMES.notifications, options),
  };
}

export async function closeQueues(queues: Queues): Promise<void> {
  await Promise.all(Object.values(queues).map((queue) => queue.close()));
}
