"use client";

import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import type { ServerToClientEvents } from "@crm/contracts";
import { useSocketContext } from "@/components/socket-provider";

/** Subscribe to one realtime event with automatic listener cleanup. */
export function useSocketEvent<E extends keyof ServerToClientEvents>(
  event: E,
  handler: ServerToClientEvents[E],
): void {
  const { socket } = useSocketContext();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!socket) return;
    const listener = (...args: never[]) => {
      (handlerRef.current as (...values: never[]) => void)(...args);
    };
    socket.on(event, listener as never);
    return () => {
      socket.off(event, listener as never);
    };
  }, [socket, event]);
}

/** Debounced server-component refresh, without a full page reload. */
export function useDebouncedRefresh(delayMs = 400): () => void {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => router.refresh(), delayMs);
  }, [router, delayMs]);
}

/**
 * Refresh once after a reconnect. Socket.IO does not replay missed events, so
 * the server-rendered page reconciles with authoritative API data instead.
 */
export function useRefreshOnReconnect(): void {
  const { status } = useSocketContext();
  const refresh = useDebouncedRefresh();
  const hasConnected = useRef(false);
  const previousStatus = useRef(status);

  useEffect(() => {
    if (previousStatus.current !== "connected" && status === "connected" && hasConnected.current) {
      refresh();
    }
    if (status === "connected") hasConnected.current = true;
    previousStatus.current = status;
  }, [status, refresh]);
}
