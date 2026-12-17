import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BarChart3, Inbox, Users } from "lucide-react";
import { AnimatedPage } from "@/components/motion/animated-page";
import { AutoRefresh } from "@/components/auto-refresh";
import { ApiError } from "@/lib/api";
import { getCurrentUser, isApiUnavailable } from "@/lib/auth";
import type { SessionUser } from "@/lib/types";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign in",
};

function toLoginNotice(error: unknown): string {
  if (isApiUnavailable(error)) {
    return "The API server is unavailable right now. You can sign in as soon as it is back.";
  }
  if (error instanceof ApiError) return error.message;
  return "The API server could not be reached. Please try again in a moment.";
}

const previewBars = [42, 68, 54, 82, 60, 90, 72];

export default async function LoginPage() {
  let user: SessionUser | null = null;
  let notice: string | null = null;

  try {
    user = await getCurrentUser();
  } catch (error) {
    // An API outage is not a logout: keep the cookies and still show the form.
    notice = toLoginNotice(error);
  }

  if (user) redirect("/");

  return (
    <AnimatedPage>
      <main className="auth-page">
        <div className="auth-shell">
          <section className="auth-brand-panel" data-reveal>
            <div className="auth-brand">
              <span className="brand-mark" aria-hidden="true">
                C
              </span>
              <span className="brand-copy">
                <span className="brand-name">
                  Support<span className="brand-accent">CRM</span>
                </span>
                <span className="brand-sub">Customer care</span>
              </span>
            </div>

            <div className="auth-hero">
              <h2 className="auth-hero-title">
                Smarter Support.
                <span>Happier Customers.</span>
              </h2>
              <p className="auth-hero-text">
                Manage tickets, communicate seamlessly, and deliver exceptional support
                &mdash; all in one place.
              </p>
            </div>

            <ul className="auth-features">
              <li>
                <span className="auth-feature-icon" aria-hidden="true">
                  <Inbox size={16} />
                </span>
                Track &amp; Resolve Tickets Faster
              </li>
              <li>
                <span className="auth-feature-icon" aria-hidden="true">
                  <Users size={16} />
                </span>
                Collaborate with Your Team
              </li>
              <li>
                <span className="auth-feature-icon" aria-hidden="true">
                  <BarChart3 size={16} />
                </span>
                Gain Insights with Real-time Analytics
              </li>
            </ul>

            <div className="auth-preview" aria-hidden="true">
              <div className="auth-preview-sidebar">
                <span className="auth-preview-logo">C</span>
                <span className="auth-preview-nav auth-preview-nav--active" />
                <span className="auth-preview-nav" />
                <span className="auth-preview-nav" />
                <span className="auth-preview-nav" />
              </div>
              <div className="auth-preview-main">
                <div className="auth-preview-head">
                  <span className="auth-preview-title">Support overview</span>
                  <span className="auth-preview-live">
                    <span className="auth-preview-live-dot" />
                    Live
                  </span>
                </div>
                <div className="auth-preview-stats">
                  <span className="auth-preview-stat">
                    <strong>128</strong>
                    Open
                  </span>
                  <span className="auth-preview-stat">
                    <strong>32</strong>
                    Pending
                  </span>
                  <span className="auth-preview-stat">
                    <strong>96</strong>
                    Resolved
                  </span>
                </div>
                <div className="auth-preview-chart">
                  {previewBars.map((height, index) => (
                    <span key={index} style={{ height: `${height}%` }} />
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="auth-card" data-reveal>
            <div className="auth-card-head">
              <span className="auth-logo" aria-hidden="true">
                C
              </span>
              <h1 className="auth-title">Welcome Back</h1>
              <p className="auth-subtitle">Sign in to your SupportCRM account</p>
            </div>

            {notice ? (
              <>
                <AutoRefresh />
                <p className="form-error" role="alert">
                  {notice}
                </p>
              </>
            ) : null}

            <div className="auth-form-slot">
              <LoginForm />
            </div>

            <p className="auth-note">Accounts are created by your administrator.</p>
          </section>
        </div>
      </main>
    </AnimatedPage>
  );
}
