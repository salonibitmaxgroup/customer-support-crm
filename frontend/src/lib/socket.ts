import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@crm/contracts";

export type RealtimeSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

// The browser talks to the Express API for realtime only. Override with
// NEXT_PUBLIC_SOCKET_URL when the API is not on localhost:4000.
export const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:4000";

let socket: RealtimeSocket | null = null;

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

/** One shared connection per browser tab. Browser only. */
export function getSocket(): RealtimeSocket | null {
  if (typeof window === "undefined") return null;
  if (socket) return socket;

  socket = io(SOCKET_URL, {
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
}
