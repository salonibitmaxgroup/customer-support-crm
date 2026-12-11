"use client";

import { useActionState } from "react";
import {
  testMailboxAction,
  toggleMailboxAction,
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

export function MailboxToggleForm({ enabled }: { enabled: boolean }) {
  const [state, formAction, pending] = useActionState(toggleMailboxAction, initialState);
  return (
    <form className="inline-form" action={formAction}>
      <input type="hidden" name="enabled" value={enabled ? "false" : "true"} />
      <button className={enabled ? "btn btn--ghost" : "btn btn--primary"} type="submit" disabled={pending}>
        {pending ? "Updating..." : enabled ? "Disable mailbox" : "Enable mailbox"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function MailboxTestForm() {
  const [state, formAction, pending] = useActionState(testMailboxAction, initialState);
  return (
    <form className="inline-form" action={formAction}>
      <button className="btn btn--primary" type="submit" disabled={pending}>
        {pending ? "Testing..." : "Test connection"}
      </button>
      <Feedback state={state} />
    </form>
  );
}
