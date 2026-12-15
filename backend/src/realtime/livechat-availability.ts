/**
 * Startup readiness for Live Chat.
 *
 * Kept small and injectable so the ordering (initialize indexes, then verify)
 * and the failure behavior can be tested without a database.
 */

export interface LiveChatAvailabilityOptions {
  /** Wait for Mongoose to finish building the model's declared indexes. */
  initIndex: () => Promise<unknown>;
  /** Read and validate the deployed unique active-conversation index. */
  verifyIndex: () => Promise<{ ok: boolean; error?: string }>;
  onReady?: () => void;
  /** Receives an actionable message. Never receives credentials. */
  onError?: (message: string) => void;
}

/**
 * Returns true only when the index is initialized and verified.
 *
 * Never throws: a failure disables Live Chat alone and leaves the rest of the
 * API serving normally.
 */
export async function prepareLiveChatAvailability(
  options: LiveChatAvailabilityOptions,
): Promise<boolean> {
  try {
    await options.initIndex();
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown index initialization error";
    options.onError?.(
      `Live chat disabled: could not initialize the active-conversation index (${message}). ` +
        "Check for duplicate active conversations, then run the live-chat index migration.",
    );
    return false;
  }

  const check = await options.verifyIndex();
  if (!check.ok) {
    options.onError?.(
      `Live chat disabled: ${check.error ?? "active-conversation index is not ready"}`,
    );
    return false;
  }

  options.onReady?.();
  return true;
}
