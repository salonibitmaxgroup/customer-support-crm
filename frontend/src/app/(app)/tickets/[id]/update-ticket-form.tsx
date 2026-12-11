"use client";

import { useActionState } from "react";
import type { TicketResponse } from "@crm/contracts";
import { updateTicketAction, type TicketActionState } from "@/actions/tickets";
import { TICKET_PRIORITY_OPTIONS, TICKET_STATUS_OPTIONS } from "@/lib/ticket-options";

const initialState: TicketActionState = {};

interface UpdateTicketFormProps {
  ticket: TicketResponse;
  canEditWorkflow: boolean;
}

export function UpdateTicketForm({ ticket, canEditWorkflow }: UpdateTicketFormProps) {
  const [state, formAction, pending] = useActionState(
    updateTicketAction.bind(null, ticket.id),
    initialState,
  );

  return (
    <form className="form" action={formAction}>
      <div className="field">
        <label className="label" htmlFor="subject">
          Subject
        </label>
        <input
          id="subject"
          name="subject"
          className="input"
          defaultValue={ticket.subject}
          maxLength={160}
          required
        />
      </div>

      <div className="field">
        <label className="label" htmlFor="description">
          Description
        </label>
        <textarea
          id="description"
          name="description"
          className="textarea"
          defaultValue={ticket.description}
          maxLength={10000}
          required
        />
      </div>

      {canEditWorkflow ? (
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="priority">
              Priority
            </label>
            <select
              id="priority"
              name="priority"
              className="select"
              defaultValue={ticket.priority}
            >
              {TICKET_PRIORITY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="status">
              Status
            </label>
            <select id="status" name="status" className="select" defaultValue={ticket.status}>
              {TICKET_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : (
        <p className="form-hint">
          Customers can edit the subject and description. Status and priority are
          managed by the support team.
        </p>
      )}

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
          {pending ? "Saving..." : "Save changes"}
        </button>
      </div>
    </form>
  );
}
