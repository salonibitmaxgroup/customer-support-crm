"use client";

import { useSocketContext, type ConnectionStatus } from "./socket-provider";

const LABELS: Record<ConnectionStatus, string> = {
  connected: "Live",
  connecting: "Connecting",
  disconnected: "Offline",
};

/** Small, unobtrusive realtime connection indicator. */
export function ConnectionStatus() {
  const { status } = useSocketContext();

  return (
    <span
      className={`connection-status connection-status--${status}`}
      role="status"
      aria-live="polite"
      title={LABELS[status]}
    >
      <span className="connection-dot" aria-hidden="true" />
      {LABELS[status]}
    </span>
  );
}
