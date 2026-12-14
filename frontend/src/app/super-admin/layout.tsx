import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { AnimatedPage } from "@/components/motion/animated-page";
import { SocketProvider } from "@/components/socket-provider";
import { requireUser } from "@/lib/auth";
import { resolveSocketUrl } from "@/lib/socket-config";

export default async function SuperAdminLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();

  // The API enforces this too; this guard only keeps the UI honest.
  if (user.role !== "SUPER_ADMIN") redirect("/");

  return (
    <SocketProvider socketUrl={resolveSocketUrl(process.env.NEXT_PUBLIC_SOCKET_URL, process.env.API_URL)}>
      <AppShell
        user={user}
        brandHref="/super-admin"
        brandSubtitle="Platform administration"
      >
        <AnimatedPage>{children}</AnimatedPage>
      </AppShell>
    </SocketProvider>
  );
}
