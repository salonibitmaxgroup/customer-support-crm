import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@crm/contracts";

export type RealtimeSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: RealtimeSocket | null = null;
let socketOrigin: string | null = null;

/** Ask the Next.js server for a short-lived socket credential. */
async function fetchSocketToken(): Promise<string | null> {
  try {
    const response = await fetch("/api/socket/token", { method: "POST", cache: "no-store" });
    if (!response.ok) return null;
    const data = (await response.json()) as { token?: unknown };
    return typeof data.token === "string" ? data.token : null;
  } catch {
    return null;
  }
}

/**
 * One shared connection per browser tab. Browser only.
 *
 * `url` is resolved by resolveSocketUrl(); this function never receives an
 * empty string, because `io("")` produces a malformed URL instead of a
 * same-origin connection.
 */
export function getSocket(url: string): RealtimeSocket | null {
  if (typeof window === "undefined") return null;
  if (socket && socketOrigin === url) return socket;

  socket?.disconnect();
  socketOrigin = url;
  socket = io(url, {
    autoConnect: false,
    reconnectionAttempts: 10,
    reconnectionDelayMax: 5000,
    // A fresh short-lived credential is requested for every attempt.
    auth: (cb: (data: Record<string, unknown>) => void) => {
      void fetchSocketToken().then((token) => cb(token ? { token } : {}));
    },
  });
  return socket;
}

export function disconnectSocket(): void {
  socket?.disconnect();
  socket = null;
  socketOrigin = null;
}
