import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AdminRequired } from "@/components/admin-required";
import { UserStatusBadge } from "@/components/badges";
import { TenantRequired } from "@/components/tenant-required";
import { getAgent } from "@/lib/agents";
import { ApiError } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { DeactivateAgentForm, EditAgentForm } from "./edit-agent-form";

export const metadata: Metadata = {
  title: "Agent",
};

interface AgentDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function AgentDetailPage({ params }: AgentDetailPageProps) {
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

  const { id } = await params;
  const agent = await getAgent(id).catch((error: unknown) => {
    if (error instanceof ApiError && error.statusCode === 404) notFound();
    throw error;
  });

  return (
    <div className="page">
      <div data-reveal>
        <Link className="back-link" href="/agents">
          <ArrowLeft size={14} aria-hidden="true" /> Back to agents
        </Link>
      </div>

      <header className="detail-header" data-reveal>
        <p className="eyebrow">Agent</p>
        <h1 className="detail-title">{agent.name}</h1>
        <div className="detail-badges">
          <UserStatusBadge status={agent.status} />
          <span className="badge badge--neutral">{agent.email}</span>
        </div>
      </header>

      <div className="detail-layout">
        <div className="stack">
          <section className="panel" aria-labelledby="edit-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="edit-title">
                Agent details
              </h2>
            </div>
            <EditAgentForm agent={agent} />
          </section>
        </div>

        <div className="stack">
          <section className="panel" aria-labelledby="meta-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="meta-title">
                Details
              </h2>
            </div>
            <dl className="meta-list">
              <div className="meta-item">
                <dt className="meta-label">Agent id</dt>
                <dd className="meta-value mono">{agent.id}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Email</dt>
                <dd className="meta-value">{agent.email}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Status</dt>
                <dd className="meta-value">
                  <UserStatusBadge status={agent.status} />
                </dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Created</dt>
                <dd className="meta-value">{formatDateTime(agent.createdAt)}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Updated</dt>
                <dd className="meta-value">{formatDateTime(agent.updatedAt)}</dd>
              </div>
            </dl>
          </section>

          <section className="panel" aria-labelledby="danger-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="danger-title">
                Deactivate
              </h2>
            </div>
            <DeactivateAgentForm agent={agent} />
          </section>
        </div>
      </div>
    </div>
  );
}