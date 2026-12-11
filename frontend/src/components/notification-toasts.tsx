"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { NotificationPayload } from "@crm/contracts";
import { useSocketEvent } from "@/hooks/use-socket";

const TOAST_DURATION_MS = 5000;
const MAX_TOASTS = 3;
const MAX_SEEN = 200;

/** Lightweight in-app notifications. Nothing is persisted. */
export function NotificationToasts() {
  const [toasts, setToasts] = useState<NotificationPayload[]>([]);
  const seen = useRef(new Set<string>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const onNotification = useCallback(
    (notification: NotificationPayload) => {
      // The same event can arrive again around reconnects.
      if (seen.current.has(notification.id)) return;
      seen.current.add(notification.id);
      if (seen.current.size > MAX_SEEN) seen.current.clear();

      setToasts((current) => [...current.slice(-(MAX_TOASTS - 1)), notification]);
      timers.current.set(
        notification.id,
        setTimeout(() => dismiss(notification.id), TOAST_DURATION_MS),
      );
    },
    [dismiss],
  );

  useSocketEvent("notification:new", onNotification);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach((timer) => clearTimeout(timer));
      pending.clear();
    };
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div className="toast" key={toast.id} role="status">
          <div className="toast-body">
            <strong className="toast-title">{toast.title}</strong>
            <p className="toast-message">{toast.message}</p>
          </div>
          <button
            type="button"
            className="toast-close"
            onClick={() => dismiss(toast.id)}
            aria-label="Dismiss notification"
          >
            x
          </button>
        </div>
      ))}
    </div>
  );
}
