import Link from "next/link";

export default function NotFound() {
  return (
    <main className="auth-page">
      <div className="panel error-panel">
        <p className="eyebrow">404</p>
        <h1 className="page-title">Page not found</h1>
        <p className="muted small">
          The page or ticket you are looking for does not exist, or you do not have
          access to it.
        </p>
        <div className="form-actions">
          <Link className="btn btn--primary" href="/">
            Back to dashboard
          </Link>
          <Link className="btn btn--ghost" href="/tickets">
            Browse tickets
          </Link>
        </div>
      </div>
    </main>
  );
}
