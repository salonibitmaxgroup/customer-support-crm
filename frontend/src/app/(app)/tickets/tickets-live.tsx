"use client";

import { useCallback } from "react";
import {
  useDebouncedRefresh,
  useRefreshOnReconnect,
  useSocketEvent,
} from "@/hooks/use-socket";

/**
 * Refreshes the current server-rendered page in place when authorized ticket
 * events arrive. Mounted once by the app shell so every panel stays current.
 */
export function TicketsLive() {
  const refresh = useDebouncedRefresh();
  useRefreshOnReconnect();
  const onEvent = useCallback(() => refresh(), [refresh]);

  useSocketEvent("ticket:created", onEvent);
  useSocketEvent("ticket:updated", onEvent);
  useSocketEvent("ticket:assigned", onEvent);
  useSocketEvent("ticket:status_changed", onEvent);
  useSocketEvent("ticket:priority_changed", onEvent);

  return null;
}