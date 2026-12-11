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

/** Attach Socket.IO to the existing Express HTTP server. */
export function createRealtimeServer(
  server: HttpServer,
  allowedOrigin: string,
): RealtimeServer {
  const instance: RealtimeServer = new Server(server, {
    cors: { origin: allowedOrigin, methods: ["GET", "POST"] },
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
