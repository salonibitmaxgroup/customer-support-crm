/**
 * Pending-message bookkeeping for live chat.
 *
 * A client message id identifies one logical message, not one send attempt.
 * The id is generated once and reused until the server acknowledges it, so a
 * timeout or a lost acknowledgement can be retried safely: the backend's
 * unique index returns the stored message instead of creating a duplicate.
 */

export interface PendingLiveChatMessage {
  clientMessageId: string;
  text: string;
}

export function createClientMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `livechat-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export class LiveChatOutbox {
  private pending: PendingLiveChatMessage | null = null;

  constructor(private readonly generateId: () => string = createClientMessageId) {}

  get current(): PendingLiveChatMessage | null {
    return this.pending;
  }

  /**
   * Id for the next attempt. Retrying the same text reuses the pending id;
   * changed text is a new logical message.
   */
  prepare(text: string): { clientMessageId: string; retry: boolean } {
    if (this.pending && this.pending.text === text) {
      return { clientMessageId: this.pending.clientMessageId, retry: true };
    }
    this.pending = { clientMessageId: this.generateId(), text };
    return { clientMessageId: this.pending.clientMessageId, retry: false };
  }

  /** Call only after a successful acknowledgement for this exact attempt. */
  acknowledge(clientMessageId: string): void {
    if (this.pending?.clientMessageId === clientMessageId) {
      this.pending = null;
    }
  }
}
