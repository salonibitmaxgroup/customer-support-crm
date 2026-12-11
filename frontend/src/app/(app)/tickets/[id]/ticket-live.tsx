"use client";

import { useCallback, useEffect } from "react";
import { useSocketContext } from "@/components/socket-provider";
import { useDebouncedRefresh, useSocketEvent } from "@/hooks/use-socket";

/**
 * Subscribes to one ticket while connected and refreshes the server-rendered
 * page for conversation events. The server re-checks access. Ticket lifecycle
 * events are handled once by the app-shell TicketsLive listener.
 */
export function TicketLive({ ticketId }: { ticketId: string }) {
  const { socket, status } = useSocketContext();
  const refresh = useDebouncedRefresh();

  useEffect(() => {
    if (!socket || status !== "connected") return;
    socket.emit("ticket:subscribe", { ticketId }, (result) => {
      if (process.env.NODE_ENV !== "production") {
        console.debug(
          "[realtime] ticket subscription",
          ticketId,
          result.ok ? "ok" : result.error,
        );
      }
    });
    return () => {
      socket.emit("ticket:unsubscribe", { ticketId });
    };
  }, [socket, status, ticketId]);

  const onEvent = useCallback(
    (event: { ticketId: string }) => {
      if (event.ticketId !== ticketId) return;
      if (process.env.NODE_ENV !== "production") {
        console.debug("[realtime] ticket conversation event received", ticketId);
      }
      refresh();
    },
    [ticketId, refresh],
  );

  useSocketEvent("comment:created", onEvent);
  useSocketEvent("activity:created", onEvent);

  return null;
}