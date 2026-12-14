"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { disconnectSocket, getSocket, type RealtimeSocket } from "@/lib/socket";

export type ConnectionStatus = "connecting" | "connected" | "disconnected";

interface SocketContextValue {
  socket: RealtimeSocket | null;
  status: ConnectionStatus;
}

const SocketContext = createContext<SocketContextValue>({
  socket: null,
  status: "disconnected",
});

export function useSocketContext(): SocketContextValue {
  return useContext(SocketContext);
}

/** Owns the single realtime connection for the signed-in browser tab. */
export function SocketProvider({
  children,
  socketUrl,
}: {
  children: ReactNode;
  /** Resolved Socket.IO origin, or null when realtime is not configured. */
  socketUrl: string | null;
}) {
  const [socket, setSocket] = useState<RealtimeSocket | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>(
    socketUrl ? "connecting" : "disconnected",
  );

  useEffect(() => {
    if (!socketUrl) {
      // No origin means no connection attempt at all. Connecting to "" would
      // produce a malformed URL and a misleading Offline state.
      setSocket(null);
      setStatus("disconnected");
      return;
    }

    const instance = getSocket(socketUrl);
    if (!instance) return;
    setSocket(instance);

    const isDev = process.env.NODE_ENV !== "production";
    // Safe diagnostics: never log credentials or payload contents.
    const onConnect = () => {
      setStatus("connected");
      if (isDev) console.debug("[realtime] socket connected");
    };
    const onDisconnect = () => {
      setStatus("disconnected");
      if (isDev) console.debug("[realtime] socket disconnected");
    };
    const onError = () => {
      setStatus("disconnected");
      if (isDev) console.debug("[realtime] socket connection failed");
    };
    const onAttempt = () => {
      setStatus("connecting");
      if (isDev) console.debug("[realtime] reconnect attempt");
    };

    instance.on("connect", onConnect);
    instance.on("disconnect", onDisconnect);
    instance.on("connect_error", onError);
    instance.io.on("reconnect_attempt", onAttempt);

    if (instance.connected) {
      onConnect();
    } else {
      setStatus("connecting");
      instance.connect();
    }

    return () => {
      instance.off("connect", onConnect);
      instance.off("disconnect", onDisconnect);
      instance.off("connect_error", onError);
      instance.io.off("reconnect_attempt", onAttempt);
      // Drop the connection with the authenticated shell (logout, layout
      // change). The next mount requests a fresh short-lived credential.
      disconnectSocket();
    };
  }, [socketUrl]);

  const value = useMemo(() => ({ socket, status }), [socket, status]);
  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}

