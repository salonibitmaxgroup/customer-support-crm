"use client";

import { useActionState, useEffect, useState } from "react";
import type { CustomerResponse } from "@crm/contracts";
import {
  deactivateCustomerAction,
  updateCustomerAction,
  type CustomerActionState,
} from "@/actions/customers";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { USER_STATUS_OPTIONS } from "@/lib/user-options";

const initialState: CustomerActionState = {};

export function EditCustomerForm({ customer }: { customer: CustomerResponse }) {
  const [state, formAction, pending] = useActionState(
    updateCustomerAction.bind(null, customer.id),
    initialState,
  );

  return (
    <form className="form" action={formAction}>
      <div className="field">
        <label className="label" htmlFor="name">
          Name
        </label>
        <input
          id="name"
          name="name"
          className="input"
          defaultValue={customer.name}
          maxLength={120}
          required
        />
      </div>

      <div className="field">
        <label className="label" htmlFor="email">
          Email
        </label>
        <input
          id="email"
          name="email"
          className="input"
          type="email"
          defaultValue={customer.email}
          maxLength={254}
          required
        />
      </div>

      <div className="field">
        <label className="label" htmlFor="status">
          Status
        </label>
        <select id="status" name="status" className="select" defaultValue={customer.status}>
          {USER_STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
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
          {pending ? "Saving..." : "Save changes"}
        </button>
      </div>
    </form>
  );
}

export function DeactivateCustomerForm({ customer }: { customer: CustomerResponse }) {
  const [state, formAction, pending] = useActionState(
    deactivateCustomerAction.bind(null, customer.id),
    initialState,
  );
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (state.success || state.error) setConfirming(false);
  }, [state.success, state.error]);

  if (customer.status === "SUSPENDED" && !state.success) {
    return <p className="muted small">This customer is already suspended and cannot sign in.</p>;
  }

  return (
    <form className="form" action={formAction}>
      <p className="muted small">
        Deactivation keeps the customer and their ticket history, but blocks
        sign-in. Set the status back to Active to reverse it.
      </p>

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
        <button
          className="btn btn--danger"
          type="button"
          onClick={() => setConfirming(true)}
          disabled={pending}
        >
          Deactivate customer
        </button>
      </div>

      <ConfirmDialog
        open={confirming}
        title="Deactivate customer?"
        description={
          <>
            <strong>{customer.name}</strong> will no longer be able to sign in. Their
            account and ticket history are kept, and you can reactivate them later by
            setting the status back to Active.
          </>
        }
        confirmLabel="Yes, deactivate"
        pendingLabel="Deactivating..."
        tone="danger"
        pending={pending}
        onCancel={() => setConfirming(false)}
      />
    </form>
  );
}