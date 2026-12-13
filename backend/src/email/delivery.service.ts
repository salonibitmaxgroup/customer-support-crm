import type { EmailMessage } from "./types.js";

/**
 * Boundary between notification generation and actual email delivery.
 *
 * Task 39 will complete the BullMQ pipeline. The API installs a handler at
 * startup (direct delivery today). The worker can later consume the same job
 * payload and add retries, backoff, idempotency and failed-job handling
 * without changing providers or templates.
 */
export interface EmailDeliveryJob {
  tenantId: string;
  template: string;
  message: EmailMessage;
  requestedAt: string;
  /** Optional idempotency key; the handler skips a key it already delivered. */
  dedupeKey?: string;
}

export type EmailDeliveryHandler = (job: EmailDeliveryJob) => Promise<void>;

let handler: EmailDeliveryHandler | null = null;

/** Install the delivery handler. Tests leave it unset, so no email work runs. */
export function setEmailDeliveryHandler(next: EmailDeliveryHandler | null): void {
  handler = next;
}

export function getEmailDeliveryHandler(): EmailDeliveryHandler | null {
  return handler;
}

/** Returns false when no delivery infrastructure is configured. */
export async function enqueueEmailDelivery(job: EmailDeliveryJob): Promise<boolean> {
  if (handler === null) return false;
  await handler(job);
  return true;
}

/** The email queue is not connected, so no durable delivery is possible. */
export class EmailServiceUnavailableError extends Error {
  readonly code = "EMAIL_SERVICE_UNAVAILABLE";

  constructor(
    message = "Email service is unavailable because the job queue is not connected. Please try again later.",
  ) {
    super(message);
    this.name = "EmailServiceUnavailableError";
  }
}
