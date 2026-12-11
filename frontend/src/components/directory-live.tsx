"use client";

import { useCallback } from "react";
import {
  useDebouncedRefresh,
  useRefreshOnReconnect,
  useSocketEvent,
} from "@/hooks/use-socket";

/**
 * Refreshes admin pages when customer, agent, user, mailbox, routing or email
 * configuration changes. The server sends this event only to tenant admins
 * and the payload never contains the changed record.
 */
export function DirectoryLive() {
  const refresh = useDebouncedRefresh();
  useRefreshOnReconnect();
  const onEvent = useCallback(() => refresh(), [refresh]);

  useSocketEvent("directory:changed", onEvent);

  return null;
}