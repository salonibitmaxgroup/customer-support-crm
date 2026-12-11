"use client";

import { useActionState, useEffect, useState } from "react";
import type { AgentResponse } from "@crm/contracts";
import {
  deactivateAgentAction,
  updateAgentAction,
  type AgentActionState,
} from "@/actions/agents";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { USER_STATUS_OPTIONS } from "@/lib/user-options";

const initialState: AgentActionState = {};

export function EditAgentForm({ agent }: { agent: AgentResponse }) {
  const [state, formAction, pending] = useActionState(
    updateAgentAction.bind(null, agent.id),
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
          defaultValue={agent.name}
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
          defaultValue={agent.email}
          maxLength={254}
          required
        />
      </div>

      <div className="field">
        <label className="label" htmlFor="status">
          Status
        </label>
        <select id="status" name="status" className="select" defaultValue={agent.status}>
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

export function DeactivateAgentForm({ agent }: { agent: AgentResponse }) {
  const [state, formAction, pending] = useActionState(
    deactivateAgentAction.bind(null, agent.id),
    initialState,
  );
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (state.success || state.error) setConfirming(false);
  }, [state.success, state.error]);

  if (agent.status === "SUSPENDED" && !state.success) {
    return <p className="muted small">This agent is already suspended and cannot sign in.</p>;
  }

  return (
    <form className="form" action={formAction}>
      <p className="muted small">
        Deactivation keeps the agent and their ticket history, but blocks sign-in
        and new ticket assignments. Set the status back to Active to reverse it.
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
          Deactivate agent
        </button>
      </div>

      <ConfirmDialog
        open={confirming}
        title="Deactivate agent?"
        description={
          <>
            <strong>{agent.name}</strong> will no longer be able to sign in or receive
            new ticket assignments. Their ticket history is kept, and you can reactivate
            them later by setting the status back to Active.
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