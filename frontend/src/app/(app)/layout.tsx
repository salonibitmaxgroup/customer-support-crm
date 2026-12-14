import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { AnimatedPage } from "@/components/motion/animated-page";
import { ServiceUnavailable } from "@/components/service-unavailable";
import { SocketProvider } from "@/components/socket-provider";
import { isApiUnavailable, requireUser } from "@/lib/auth";
import { resolveSocketUrl } from "@/lib/socket-config";

export default async function AppLayout({ children }: { children: ReactNode }) {
  let user;
  try {
    user = await requireUser();
  } catch (error) {
    // An API outage is not a logout: render a friendly notice instead of a
    // 500 and keep the session cookies untouched.
    if (isApiUnavailable(error)) return <ServiceUnavailable />;
    throw error;
  }

  // Super Admins belong to the platform panel, not a company workspace.
  if (user.role === "SUPER_ADMIN") redirect("/super-admin");

  return (
    <SocketProvider socketUrl={resolveSocketUrl(process.env.NEXT_PUBLIC_SOCKET_URL, process.env.API_URL)}>
      <AppShell user={user}>
        <AnimatedPage>{children}</AnimatedPage>
      </AppShell>
    </SocketProvider>
  );
}