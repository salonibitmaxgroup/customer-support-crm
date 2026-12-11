"use client";

import { useActionState } from "react";
import { updateTicketAction, type TicketActionState } from "@/actions/tickets";
import { TICKET_STATUS_OPTIONS } from "@/lib/ticket-options";

const initialState: TicketActionState = {};

interface AgentStatusFormProps {
  ticketId: string;
  status: string;
}

/** Agents may change the ticket status only, never priority or assignment. */
export function AgentStatusForm({ ticketId, status }: AgentStatusFormProps) {
  const [state, formAction, pending] = useActionState(
    updateTicketAction.bind(null, ticketId),
    initialState,
  );

  return (
    <form className="chat-status-form" action={formAction}>
      <div className="field">
        <label className="label" htmlFor="agent-status">
          Ticket status
        </label>
        <select
          id="agent-status"
          name="status"
          className="select"
          defaultValue={status}
          disabled={pending}
        >
          {TICKET_STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className="form-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Updating..." : "Update status"}
        </button>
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
    </form>
  );
}
