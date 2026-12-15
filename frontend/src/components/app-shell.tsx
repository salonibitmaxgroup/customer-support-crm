"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { logoutAction } from "@/actions/session";
import { initials } from "@/lib/format";
import { ROLE_LABELS, type SessionUser } from "@/lib/types";
import { TicketsLive } from "@/app/(app)/tickets/tickets-live";
import { ConnectionStatus } from "./connection-status";
import { DirectoryLive } from "./directory-live";
import { DockNavigation } from "./dock-navigation";
import { NotificationToasts } from "./notification-toasts";
import { AgentLiveChat } from "./livechat/agent-live-chat";
import { CustomerLiveChat } from "./livechat/customer-live-chat";

interface AppShellProps {
  user: SessionUser;
  children: ReactNode;
  /** Where the brand links. Platform admins stay inside their panel. */
  brandHref?: string;
  brandSubtitle?: string;
}

export function AppShell({
  user,
  children,
  brandHref = "/",
  brandSubtitle = "Customer care",
}: AppShellProps) {
  return (
    <div className="shell">
      <header className="topbar">
        <Link href={brandHref} className="brand topbar-brand">
          <span className="brand-mark" aria-hidden="true">
            C
          </span>
          <span className="brand-text">
            <span className="brand-name">Support CRM</span>
            <span className="brand-sub">{brandSubtitle}</span>
          </span>
        </Link>

        <div className="topbar-spacer" />

        <ConnectionStatus />

        <div className="user-area">
          <span className="avatar" aria-hidden="true">
            {initials(user.name)}
          </span>
          <span className="user-meta">
            <span className="user-name">{user.name}</span>
            <span className="user-role">{ROLE_LABELS[user.role]}</span>
          </span>
          <form action={logoutAction}>
            <button type="submit" className="btn btn--ghost btn--sm">
              Log out
            </button>
          </form>
        </div>
      </header>

      <main className="content">{children}</main>

      <DockNavigation role={user.role} />
      <TicketsLive />
      <DirectoryLive />
      <NotificationToasts />
      {user.role === "CUSTOMER" ? <CustomerLiveChat /> : null}
      {user.role === "AGENT" ? <AgentLiveChat agentId={user.id} /> : null}
    </div>
  );
}
