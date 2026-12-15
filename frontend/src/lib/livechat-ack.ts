/** Human-readable text for a live-chat acknowledgement error. */
export function describeLiveChatError(error?: string, retryAfterMs?: number): string {
  if (error === "rate_limited") {
    const seconds = Math.max(1, Math.ceil((retryAfterMs ?? 1000) / 1000));
    return `Too many requests. Try again in ${seconds}s.`;
  }
  if (error === "ended") return "This conversation has ended.";
  if (error === "unavailable") return "Live chat is temporarily unavailable. Please try again.";
  if (error === "invalid_payload") return "That message could not be sent.";
  if (error === "already_assigned") return "Another agent accepted this chat.";
  if (error === "forbidden") return "You are not allowed to do that.";
  if (error === "not_found") return "This conversation is no longer available.";
  return "Something went wrong. Please try again.";
}
