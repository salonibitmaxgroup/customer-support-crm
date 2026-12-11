"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { AgentResponse, TeamMemberSummary, TeamResponse } from "@crm/contracts";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  addTeamMemberAction,
  createTeamAction,
  removeTeamMemberAction,
  updateTeamAction,
  type AdminActionState,
} from "@/actions/admin";

const initialState: AdminActionState = {};

function Feedback({ state }: { state: AdminActionState }) {
  if (!state.error && !state.success) return null;
  return (
    <>
      {state.error ? <p className="form-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="form-success" role="status">{state.success}</p> : null}
    </>
  );
}

export function CreateTeamForm() {
  const [state, formAction, pending] = useActionState(createTeamAction, initialState);
  return (
    <form className="form" action={formAction}>
      <div className="field">
        <label className="label" htmlFor="team-name">Team name</label>
        <input id="team-name" name="name" className="input" maxLength={120} required />
      </div>
      <div className="field">
        <label className="label" htmlFor="team-description">Description</label>
        <textarea id="team-description" name="description" className="input" rows={3} maxLength={500} />
      </div>
      <Feedback state={state} />
      <div className="form-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Creating..." : "Create team"}
        </button>
        <Link className="btn btn--ghost" href="/admin/teams">Cancel</Link>
      </div>
    </form>
  );
}

export function EditTeamForm({ team }: { team: TeamResponse }) {
  const [state, formAction, pending] = useActionState(
    updateTeamAction.bind(null, team.id),
    initialState,
  );
  return (
    <form className="form" action={formAction}>
      <div className="field">
        <label className="label" htmlFor="edit-team-name">Team name</label>
        <input id="edit-team-name" name="name" className="input" defaultValue={team.name} maxLength={120} required />
      </div>
      <div className="field">
        <label className="label" htmlFor="edit-team-description">Description</label>
        <textarea id="edit-team-description" name="description" className="input" rows={3} maxLength={500} defaultValue={team.description ?? ""} />
      </div>
      <div className="field">
        <label className="label" htmlFor="edit-team-status">Status</label>
        <select id="edit-team-status" name="status" className="select" defaultValue={team.status}>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
        </select>
      </div>
      <Feedback state={state} />
      <div className="form-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save team"}
        </button>
      </div>
    </form>
  );
}

export function AddTeamMemberForm({
  teamId,
  agents,
}: {
  teamId: string;
  agents: AgentResponse[];
}) {
  const [state, formAction, pending] = useActionState(
    addTeamMemberAction.bind(null, teamId),
    initialState,
  );
  if (agents.length === 0) {
    return <p className="muted small">Every active agent is already on this team.</p>;
  }
  return (
    <form className="form" action={formAction}>
      <div className="field">
        <label className="label" htmlFor="team-agent">Add agent</label>
        <select id="team-agent" name="agentId" className="select" defaultValue="" required>
          <option value="" disabled>Select an active agent</option>
          {agents.map((agent) => (
            <option key={agent.id} value={agent.id}>{agent.name} ({agent.email})</option>
          ))}
        </select>
      </div>
      <Feedback state={state} />
      <div className="form-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Adding..." : "Add to team"}
        </button>
      </div>
    </form>
  );
}

export function RemoveTeamMemberForm({
  teamId,
  member,
}: {
  teamId: string;
  member: TeamMemberSummary;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(
    removeTeamMemberAction.bind(null, teamId, member.id),
    initialState,
  );
  return (
    <form className="inline-form" action={formAction}>
      <Feedback state={state} />
      <button className="btn btn--ghost btn--sm" type="button" onClick={() => setOpen(true)} disabled={pending}>
        Remove
      </button>
      <ConfirmDialog
        open={open}
        title={`Remove ${member.name} from this team?`}
        description="Ticket assignments are not changed. The agent keeps their account."
        confirmLabel="Remove"
        pendingLabel="Removing..."
        pending={pending}
        onCancel={() => setOpen(false)}
      />
    </form>
  );
}
