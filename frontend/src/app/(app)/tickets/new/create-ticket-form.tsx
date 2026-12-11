"use client";

import { useActionState } from "react";
import type { CustomerResponse } from "@crm/contracts";
import { createTicketAction, type TicketActionState } from "@/actions/tickets";
import { TICKET_CHANNEL_OPTIONS, TICKET_PRIORITY_OPTIONS } from "@/lib/ticket-options";

const initialState: TicketActionState = {};

interface CreateTicketFormProps {
  /** Admins pick the customer. Customers are always the signed-in user. */
  customers?: CustomerResponse[];
}

export function CreateTicketForm({ customers }: CreateTicketFormProps) {
  const [state, formAction, pending] = useActionState(createTicketAction, initialState);

  return (
    <form className="form" action={formAction}>
      {customers ? (
        <div className="field">
          <label className="label" htmlFor="customerId">
            Customer
          </label>
          <select id="customerId" name="customerId" className="select" defaultValue="" required>
            <option value="" disabled>
              Select a customer
            </option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name} ({customer.email})
              </option>
            ))}
          </select>
          <p className="form-hint">Only customers of your company are listed.</p>
        </div>
      ) : null}

      <div className="field">
        <label className="label" htmlFor="subject">
          Subject <span className="label-required" aria-hidden="true">*</span>
        </label>
        <input
          id="subject"
          name="subject"
          className="input"
          placeholder="Short summary of the issue"
          maxLength={160}
          required
        />
      </div>

      <div className="field">
        <label className="label" htmlFor="description">
          Description <span className="label-required" aria-hidden="true">*</span>
        </label>
        <textarea
          id="description"
          name="description"
          className="textarea"
          placeholder="What happened? Include any details that help us reproduce the issue."
          maxLength={10000}
          required
        />
        <p className="form-hint">
          The support team replies in the ticket chat. You can add more details there.
        </p>
      </div>

      <div className="field-row">
        <div className="field">
          <label className="label" htmlFor="priority">
            Priority
          </label>
          <select id="priority" name="priority" className="select" defaultValue="NORMAL">
            {TICKET_PRIORITY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        {customers ? (
          <div className="field">
            <label className="label" htmlFor="channel">
              Channel
            </label>
            <select id="channel" name="channel" className="select" defaultValue="WEB">
              {TICKET_CHANNEL_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}

      <div className="form-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Creating..." : "Create ticket"}
        </button>
      </div>
    </form>
  );
}
