"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Re-runs the current server components with a bounded exponential backoff.
 * Mount it only while a dependency is known to be unavailable: once the
 * dependency recovers, the next refresh renders normal content and unmounts
 * this component. Cookies and client state are never touched.
 */
const DELAYS_MS = [3000, 5000, 8000, 12000, 15000];

export function AutoRefresh() {
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const delay = DELAYS_MS[Math.min(attempt, DELAYS_MS.length - 1)];
    const timer = setTimeout(() => {
      router.refresh();
      setAttempt((value) => value + 1);
    }, delay);
    return () => clearTimeout(timer);
  }, [attempt, router]);

  return null;
}
