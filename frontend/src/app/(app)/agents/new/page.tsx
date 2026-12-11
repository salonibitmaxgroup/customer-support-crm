import type { Metadata } from "next";
import Link from "next/link";
import { AdminRequired } from "@/components/admin-required";
import { TenantRequired } from "@/components/tenant-required";
import { requireUser } from "@/lib/auth";
import { CreateAgentForm } from "./create-agent-form";

export const metadata: Metadata = {
  title: "New agent",
};

export default async function NewAgentPage() {
  const user = await requireUser();

  if (user.role === "SUPER_ADMIN") {
    return <TenantRequired />;
  }
  if (user.role !== "ADMIN") {
    return (
      <AdminRequired
        title="Agents"
        description="Support team members, workload and assignment overview."
      />
    );
  }

  return (
    <div className="page">
      <div>
        <Link className="small" href="/agents">
          Back to agents
        </Link>
      </div>

      <header className="page-header">
        <div>
          <p className="eyebrow">Team</p>
          <h1 className="page-title">New agent</h1>
          <p className="muted small">The agent can sign in with this email and password.</p>
        </div>
      </header>

      <div className="panel" style={{ maxWidth: "720px" }}>
        <CreateAgentForm />
      </div>
    </div>
  );
}
