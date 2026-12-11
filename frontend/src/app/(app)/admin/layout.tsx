import type { ReactNode } from "react";
import { AdminRequired } from "@/components/admin-required";
import { TenantRequired } from "@/components/tenant-required";
import { requireUser } from "@/lib/auth";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  if (user.role === "SUPER_ADMIN") return <TenantRequired />;
  if (user.role !== "ADMIN") {
    return (
      <AdminRequired
        title="Admin dashboard"
        description="Only company admins can open the administration workspace."
      />
    );
  }
  return <div className="admin-area">{children}</div>;
}
