"use client";

import Link from "next/link";
import { useEffect } from "react";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ErrorPage({ error, reset }: ErrorPageProps) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="auth-page">
      <div className="panel error-panel">
        <p className="eyebrow">Something went wrong</p>
        <h1 className="page-title">This page could not be loaded</h1>
        <p className="muted small">
          The API may be unavailable, or your session may have ended. Try again,
          and sign in again if the problem continues.
        </p>
        <div className="form-actions">
          <button className="btn btn--primary" type="button" onClick={() => reset()}>
            Try again
          </button>
          <Link className="btn btn--ghost" href="/login">
            Go to sign in
          </Link>
        </div>
      </div>
    </main>
  );
}
