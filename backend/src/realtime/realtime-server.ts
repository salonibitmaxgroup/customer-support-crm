import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import type { ClientToServerEvents, RealtimeRole, ServerToClientEvents } from "@crm/contracts";

/** Trusted per-socket state set by the authentication middleware. */
export interface SocketData {
  userId: string;
  role: RealtimeRole;
  tenantId?: string;
  ticketRooms: Set<string>;
}

export type RealtimeServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

let realtimeServer: RealtimeServer | null = null;

/**
 * Normalize one browser origin. Browsers send origins without a trailing
 * slash, so a configured value like "https://app.example.com/" must match.
 * Blank entries are dropped: an empty environment value is not an origin.
 */
export function normalizeOrigin(origin: string): string | null {
  const normalized = origin.trim().replace(/\/+$/, "");
  return normalized.length === 0 ? null : normalized;
}

/** Normalize, de-duplicate and drop blank origins, preserving order. */
export function normalizeOrigins(origins: readonly string[]): string[] {
  const result: string[] = [];
  for (const origin of origins) {
    const normalized = normalizeOrigin(origin);
    if (normalized !== null && !result.includes(normalized)) result.push(normalized);
  }
  return result;
}

/** Attach Socket.IO to the existing Express HTTP server. */
export function createRealtimeServer(
  server: HttpServer,
  allowedOrigins: string | readonly string[],
): RealtimeServer {
  const origins = normalizeOrigins(
    typeof allowedOrigins === "string" ? [allowedOrigins] : allowedOrigins,
  );

  const instance: RealtimeServer = new Server(server, {
    ...(origins.length === 0
      ? {}
      : { cors: { origin: origins, methods: ["GET", "POST"] } }),
    // Browsers always send Origin on the handshake. Reject an origin that is
    // not configured for both polling and WebSocket upgrades. Non-browser
    // clients send no Origin; the socket credential still authenticates them.
    allowRequest: (request, callback) => {
      const origin = request.headers.origin;
      callback(null, origin === undefined || origins.length === 0 || origins.includes(origin));
    },
    // Only small JSON events are expected from clients.
    maxHttpBufferSize: 100_000,
  });
  realtimeServer = instance;
  return instance;
}

export function getRealtimeServer(): RealtimeServer | null {
  return realtimeServer;
}

/** Used by graceful shutdown and tests. */
export function clearRealtimeServer(): void {
  realtimeServer = null;
}
