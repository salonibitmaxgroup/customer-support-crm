import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";

/**
 * Shown when the API cannot be reached at all. This is not a logout: the
 * HttpOnly session cookies stay untouched, and AutoRefresh retries until the
 * API is back.
 */
export function ServiceUnavailable() {
  return (
    <div className="page">
      <AutoRefresh />
      <header className="page-header">
        <div>
          <p className="eyebrow">Temporary outage</p>
          <h1 className="page-title">Support service is unavailable</h1>
        </div>
      </header>
      <div className="notice" role="status">
        <div>
          <strong>The API server cannot be reached right now.</strong>
          <p>
            Your session is safe. This page retries automatically as soon as
            the service is back. If the problem continues, contact your
            administrator.
          </p>
        </div>
      </div>
      <div className="form-actions">
        <Link className="btn btn--primary" href="/">
          Try again
        </Link>
        <Link className="btn btn--ghost" href="/login">
          Go to sign in
        </Link>
      </div>
    </div>
  );
}
