"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function SuperAdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="panel error-panel">
      <p className="eyebrow">Platform administration</p>
      <h1 className="page-title">Something went wrong</h1>
      <p className="muted">
        The platform panel could not load this page. Try again, or return to the
        overview.
      </p>
      <div className="form-actions">
        <button className="btn btn--primary" type="button" onClick={reset}>
          Try again
        </button>
        <Link className="btn btn--ghost" href="/super-admin">Back to overview</Link>
      </div>
    </div>
  );
}