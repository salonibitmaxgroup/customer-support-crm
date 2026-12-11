import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AddTeamMemberForm, EditTeamForm, RemoveTeamMemberForm } from "@/components/admin/team-forms";
import { PageHeader } from "@/components/page-header";
import { ApiError } from "@/lib/api";
import { getTeam } from "@/lib/admin";
import { listAgents } from "@/lib/agents";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Manage team" };

export default async function AdminTeamDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const team = await getTeam(id).catch((error: unknown) => {
    if (error instanceof ApiError && error.statusCode === 404) notFound();
    throw error;
  });
  const agents = await listAgents({ status: "ACTIVE", limit: 100 });
  const memberIds = new Set((team.members ?? []).map((member) => member.id));
  const availableAgents = agents.items.filter((agent) => !memberIds.has(agent.id));

  return (
    <div className="page">
      <div data-reveal><Link className="back-link" href="/admin/teams"><ArrowLeft size={14} aria-hidden="true" /> Back to teams</Link></div>
      <PageHeader eyebrow="Team" title={team.name} description={team.description ?? "No description."} />
      <div className="detail-layout">
        <div className="stack">
          <section className="panel" aria-labelledby="team-members-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="team-members-title">Members</h2>
              <span className="badge badge--neutral">{team.memberCount} · {team.openTickets} open tickets</span>
            </div>
            {(team.members ?? []).length === 0 ? (
              <p className="muted small">No agents on this team yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Agent</th><th>Status</th><th>Open tickets</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {(team.members ?? []).map((member) => (
                      <tr key={member.id}>
                        <td>{member.name}<div className="muted small">{member.email}</div></td>
                        <td>{member.status === "ACTIVE" ? "Active" : "Suspended"}</td>
                        <td>{member.openTickets}</td>
                        <td className="table-actions"><RemoveTeamMemberForm teamId={team.id} member={member} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="panel-section">
              <AddTeamMemberForm teamId={team.id} agents={availableAgents} />
            </div>
          </section>
        </div>
        <div className="stack">
          <section className="panel form-panel" aria-labelledby="team-edit-title" data-reveal>
            <div className="panel-header"><h2 className="panel-title" id="team-edit-title">Team settings</h2></div>
            <EditTeamForm team={team} />
          </section>
          <section className="panel" aria-labelledby="team-meta-title" data-reveal>
            <div className="panel-header"><h2 className="panel-title" id="team-meta-title">Details</h2></div>
            <dl className="meta-list">
              <div className="meta-item"><dt className="meta-label">Status</dt><dd className="meta-value">{team.status === "ACTIVE" ? "Active" : "Inactive"}</dd></div>
              <div className="meta-item"><dt className="meta-label">Created</dt><dd className="meta-value">{formatDateTime(team.createdAt)}</dd></div>
              <div className="meta-item"><dt className="meta-label">Updated</dt><dd className="meta-value">{formatDateTime(team.updatedAt)}</dd></div>
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
