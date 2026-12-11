"use client";

import { useEffect, useState } from "react";
import { useActionState } from "react";
import type { PlatformUserSummary } from "@crm/contracts";
import { updateAdministratorAction, type PlatformActionState } from "@/actions/platform";
import { ConfirmDialog } from "@/components/confirm-dialog";

const initialState: PlatformActionState = {};

export function AdministratorStatusForm({
  administrator,
}: {
  administrator: PlatformUserSummary;
}) {
  const [confirming, setConfirming] = useState(false);
  const [state, formAction, pending] = useActionState(
    updateAdministratorAction.bind(null, administrator.id),
    initialState,
  );

  const isActive = administrator.status === "ACTIVE";
  const nextStatus = isActive ? "SUSPENDED" : "ACTIVE";

  useEffect(() => {
    if (state.success) setConfirming(false);
  }, [state]);

  return (
    <form className="form" action={formAction}>
      <input type="hidden" name="status" value={nextStatus} />

      <p className="muted small">
        {isActive
          ? "Deactivating blocks this administrator from signing in. Their company and data are not affected."
          : "This administrator is deactivated. Activating restores sign-in."}
      </p>

      {state.error ? <p className="form-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="form-success" role="status">{state.success}</p> : null}

      <div className="form-actions">
        {isActive ? (
          <button className="btn btn--danger" type="button" onClick={() => setConfirming(true)}>
            Deactivate administrator
          </button>
        ) : (
          <button className="btn btn--primary" type="submit" disabled={pending}>
            {pending ? "Activating..." : "Activate administrator"}
          </button>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        title={`Deactivate ${administrator.name}?`}
        description="This administrator will no longer be able to sign in. You can reactivate the account later."
        confirmLabel="Deactivate"
        pendingLabel="Deactivating..."
        tone="danger"
        pending={pending}
        onCancel={() => setConfirming(false)}
      />
    </form>
  );
}