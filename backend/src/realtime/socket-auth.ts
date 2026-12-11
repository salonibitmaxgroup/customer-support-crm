import { verifySocketToken } from "@crm/auth";
import { TENANT_STATUS, TenantModel, USER_STATUS, UserModel } from "@crm/database";
import type { RealtimeServer } from "./realtime-server.js";

export interface SocketAuthOptions {
  jwtSecret: string;
}

/**
 * Authenticate every Socket.IO handshake.
 *
 * The browser presents a short-lived socket credential minted by the backend
 * through the Next.js session proxy. Identity, role and tenant are re-checked
 * against the database; the client never supplies them.
 */
export function registerSocketAuth(
  io: RealtimeServer,
  { jwtSecret }: SocketAuthOptions,
): void {
  io.use(async (socket, next) => {
    try {
      const token: unknown = socket.handshake.auth?.token;
      if (typeof token !== "string" || token.length === 0) {
        next(new Error("unauthorized"));
        return;
      }

      const claims = await verifySocketToken(token, jwtSecret);

      // A token alone is never enough: re-check the live database state.
      const user = await UserModel.findById(claims.userId);
      if (!user || user.status !== USER_STATUS.ACTIVE) {
        next(new Error("unauthorized"));
        return;
      }
      if (user.role !== claims.role) {
        next(new Error("unauthorized"));
        return;
      }

      if (claims.role === "SUPER_ADMIN") {
        if (user.tenantId != null) {
          next(new Error("unauthorized"));
          return;
        }
        socket.data = { userId: claims.userId, role: claims.role, ticketRooms: new Set() };
        next();
        return;
      }

      const tenantId = user.tenantId?.toString();
      if (!tenantId || tenantId !== claims.tenantId) {
        next(new Error("unauthorized"));
        return;
      }
      const tenant = await TenantModel.findById(tenantId);
      if (!tenant || tenant.status !== TENANT_STATUS.ACTIVE) {
        next(new Error("unauthorized"));
        return;
      }

      socket.data = {
        userId: claims.userId,
        role: claims.role,
        tenantId,
        ticketRooms: new Set(),
      };
      next();
    } catch {
      // Never log the credential or the verification reason.
      next(new Error("unauthorized"));
    }
  });
}
