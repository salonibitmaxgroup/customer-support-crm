"use client";

import { useActionState } from "react";
import type { AgentResponse } from "@crm/contracts";
import { assignTicketAction, type TicketActionState } from "@/actions/tickets";

const initialState: TicketActionState = {};

interface AssignTicketFormProps {
  ticketId: string;
  currentAgentId?: string;
  agents: AgentResponse[];
}

export function AssignTicketForm({ ticketId, currentAgentId, agents }: AssignTicketFormProps) {
  const [state, formAction, pending] = useActionState(
    assignTicketAction.bind(null, ticketId),
    initialState,
  );

  if (agents.length === 0) {
    return (
      <p className="muted small">
        No active agents are available. Add an agent from the Agents page first.
      </p>
    );
  }

  return (
    <form className="form" action={formAction}>
      <div className="field">
        <label className="label" htmlFor="assignedAgentId">
          Agent
        </label>
        <select
          id="assignedAgentId"
          name="assignedAgentId"
          className="select"
          defaultValue={currentAgentId ?? ""}
          required
        >
          <option value="" disabled>
            Select an agent
          </option>
          {agents.map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name} ({agent.email})
            </option>
          ))}
        </select>
        <p className="form-hint">Only active agents of your company are listed.</p>
      </div>

      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.success ? (
        <p className="form-success" role="status">
          {state.success}
        </p>
      ) : null}

      <div className="form-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Assigning..." : "Assign ticket"}
        </button>
      </div>
    </form>
  );
}
