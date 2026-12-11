import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { AnimatedPage } from "@/components/motion/animated-page";
import { SocketProvider } from "@/components/socket-provider";
import { requireUser } from "@/lib/auth";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();

  // Super Admins belong to the platform panel, not a company workspace.
  if (user.role === "SUPER_ADMIN") redirect("/super-admin");

  return (
    <SocketProvider>
      <AppShell user={user}>
        <AnimatedPage>{children}</AnimatedPage>
      </AppShell>
    </SocketProvider>
  );
}