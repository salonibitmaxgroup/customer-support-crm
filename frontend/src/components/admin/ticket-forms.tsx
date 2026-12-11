"use client";

import { useActionState, useState } from "react";
import type { AgentResponse, TicketResponse } from "@crm/contracts";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  assignAdminTicketAction,
  unassignAdminTicketAction,
  updateAdminTicketAction,
  type AdminActionState,
} from "@/actions/admin";
import { TICKET_PRIORITY_OPTIONS, TICKET_STATUS_OPTIONS } from "@/lib/ticket-options";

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

export function AdminAssignTicketForm({
  ticketId,
  currentAgentId,
  agents,
}: {
  ticketId: string;
  currentAgentId?: string;
  agents: AgentResponse[];
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [assignState, assignAction, assignPending] = useActionState(
    assignAdminTicketAction.bind(null, ticketId),
    initialState,
  );
  const [unassignState, unassignAction, unassignPending] = useActionState(
    unassignAdminTicketAction.bind(null, ticketId),
    initialState,
  );

  return (
    <div className="stack">
      {agents.length === 0 ? (
        <p className="muted small">No active agents are available. Add an agent first.</p>
      ) : (
        <form className="form" action={assignAction}>
          <div className="field">
            <label className="label" htmlFor="admin-assigned-agent">Agent</label>
            <select id="admin-assigned-agent" name="assignedAgentId" className="select" defaultValue={currentAgentId ?? ""} required>
              <option value="" disabled>Select an active agent</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>{agent.name} ({agent.email})</option>
              ))}
            </select>
            <p className="form-hint">Only active agents in this company are listed.</p>
          </div>
          <Feedback state={assignState} />
          <div className="form-actions">
            <button className="btn btn--primary" type="submit" disabled={assignPending}>
              {assignPending ? "Assigning..." : currentAgentId ? "Reassign ticket" : "Assign ticket"}
            </button>
          </div>
        </form>
      )}

      {currentAgentId ? (
        <form action={unassignAction}>
          <Feedback state={unassignState} />
          <button className="btn btn--ghost" type="button" onClick={() => setConfirmOpen(true)} disabled={unassignPending}>
            Unassign agent
          </button>
          <ConfirmDialog
            open={confirmOpen}
            title="Unassign this ticket?"
            description="The ticket returns to the unassigned queue. The agent is not notified."
            confirmLabel="Unassign"
            pendingLabel="Unassigning..."
            pending={unassignPending}
            onCancel={() => setConfirmOpen(false)}
          />
        </form>
      ) : null}
    </div>
  );
}

export function AdminUpdateTicketForm({ ticket }: { ticket: TicketResponse }) {
  const [state, formAction, pending] = useActionState(
    updateAdminTicketAction.bind(null, ticket.id),
    initialState,
  );
  return (
    <form className="form" action={formAction}>
      <div className="field">
        <label className="label" htmlFor="admin-ticket-status">Status</label>
        <select id="admin-ticket-status" name="status" className="select" defaultValue={ticket.status}>
          {TICKET_STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="label" htmlFor="admin-ticket-priority">Priority</label>
        <select id="admin-ticket-priority" name="priority" className="select" defaultValue={ticket.priority}>
          {TICKET_PRIORITY_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </div>
      <Feedback state={state} />
      <div className="form-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Saving..." : "Update ticket"}
        </button>
      </div>
    </form>
  );
}
