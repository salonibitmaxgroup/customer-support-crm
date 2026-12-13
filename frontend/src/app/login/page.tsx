import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Inbox, ShieldCheck, Users } from "lucide-react";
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
              <span>
                <span className="brand-name">Support CRM</span>
                <span className="brand-sub">Customer care</span>
              </span>
            </div>

            <div className="auth-hero">
              <h2 className="auth-hero-title">Support that feels calm.</h2>
              <p className="auth-hero-text">
                One workspace for your ticket queue, customer directory and support
                team.
              </p>
            </div>

            <ul className="auth-features">
              <li>
                <Inbox size={16} aria-hidden="true" /> Shared support queue
              </li>
              <li>
                <Users size={16} aria-hidden="true" /> Customer directory
              </li>
              <li>
                <ShieldCheck size={16} aria-hidden="true" /> Role-based access
              </li>
            </ul>
          </section>

          <section className="auth-card" data-reveal>
            <h1 className="auth-title">Sign in</h1>
            <p className="auth-subtitle">Use your CRM account to continue.</p>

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
