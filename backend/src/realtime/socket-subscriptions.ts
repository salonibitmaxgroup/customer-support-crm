import type { TenantUserContext } from "@crm/auth";
import type { SubscriptionResult, TicketSubscription } from "@crm/contracts";
import { TicketModel } from "@crm/database";
import { canAccessTicket } from "../services/ticket.service.js";
import {
  isObjectId,
  MAX_TICKET_SUBSCRIPTIONS,
  ticketCustomerRoom,
  ticketStaffRoom,
  tenantStaffRoom,
  userRoom,
} from "./room-names.js";
import type { RealtimeServer } from "./realtime-server.js";

type TicketFilter = Parameters<typeof TicketModel.findOne>[0];

/**
 * Join server-controlled rooms and validate every ticket subscription against
 * the existing authorization rules. The client never names a room.
 */
export function registerSocketSubscriptions(io: RealtimeServer): void {
  io.on("connection", (socket) => {
    socket.join(userRoom(socket.data.userId));
    if (socket.data.role === "ADMIN" && socket.data.tenantId) {
      socket.join(tenantStaffRoom(socket.data.tenantId));
    }

    socket.emit("connection:ready", {
      userId: socket.data.userId,
      role: socket.data.role,
      ...(socket.data.tenantId === undefined ? {} : { tenantId: socket.data.tenantId }),
    });

    socket.on("ticket:subscribe", async (payload: TicketSubscription, ack?: (result: SubscriptionResult) => void) => {
      try {
        const ticketId = payload?.ticketId;
        if (!isObjectId(ticketId)) {
          ack?.({ ok: false, error: "invalid_ticket" });
          return;
        }
        if (!socket.data.tenantId) {
          // Super admins get no implicit tenant ticket access.
          ack?.({ ok: false, error: "forbidden" });
          return;
        }
        if (
          socket.data.ticketRooms.size >= MAX_TICKET_SUBSCRIPTIONS &&
          !socket.data.ticketRooms.has(ticketId)
        ) {
          ack?.({ ok: false, error: "limit_reached" });
          return;
        }

        const ticket = await TicketModel.findOne({
          _id: ticketId,
          tenantId: socket.data.tenantId,
        } as unknown as TicketFilter);

        const actor = {
          userId: socket.data.userId,
          tenantId: socket.data.tenantId,
          role: socket.data.role,
        } as TenantUserContext;

        if (!ticket || !canAccessTicket(actor, ticket)) {
          ack?.({ ok: false, error: "forbidden" });
          return;
        }

        // Separate audiences: customers never share a room with staff.
        socket.join(
          socket.data.role === "CUSTOMER"
            ? ticketCustomerRoom(ticketId)
            : ticketStaffRoom(ticketId),
        );
        socket.data.ticketRooms.add(ticketId);
        ack?.({ ok: true });
      } catch {
        ack?.({ ok: false, error: "unavailable" });
      }
    });

    socket.on("ticket:unsubscribe", (payload: TicketSubscription) => {
      const ticketId = payload?.ticketId;
      if (!isObjectId(ticketId)) return;
      socket.leave(ticketStaffRoom(ticketId));
      socket.leave(ticketCustomerRoom(ticketId));
      socket.data.ticketRooms.delete(ticketId);
    });

    socket.on("disconnect", () => {
      // Socket.IO removes the socket from every room automatically.
      socket.data.ticketRooms.clear();
    });
  });
}

