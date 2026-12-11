"use client";

import { useEffect, useState } from "react";
import { useActionState } from "react";
import type { PlatformTenantSummary } from "@crm/contracts";
import { setTenantStatusAction, type PlatformActionState } from "@/actions/platform";
import { ConfirmDialog } from "@/components/confirm-dialog";

const initialState: PlatformActionState = {};

export function TenantAccessPanel({ tenant }: { tenant: PlatformTenantSummary }) {
  const [confirming, setConfirming] = useState(false);

  const [suspendState, suspendAction, suspendPending] = useActionState(
    setTenantStatusAction.bind(null, tenant.id, "suspend"),
    initialState,
  );
  const [reactivateState, reactivateAction, reactivatePending] = useActionState(
    setTenantStatusAction.bind(null, tenant.id, "reactivate"),
    initialState,
  );

  useEffect(() => {
    if (suspendState.success) setConfirming(false);
  }, [suspendState]);

  if (tenant.status === "SUSPENDED") {
    return (
      <form className="form" action={reactivateAction}>
        <p className="muted small">
          This company is suspended. Its users cannot sign in or use the CRM, and
          its data is retained.
        </p>
        {reactivateState.error ? (
          <p className="form-error" role="alert">{reactivateState.error}</p>
        ) : null}
        {reactivateState.success ? (
          <p className="form-success" role="status">{reactivateState.success}</p>
        ) : null}
        <div className="form-actions">
          <button className="btn btn--primary" type="submit" disabled={reactivatePending}>
            {reactivatePending ? "Reactivating..." : "Reactivate company"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <form className="form" action={suspendAction}>
      <p className="muted small">
        Suspending blocks every company user from signing in. No company data is
        deleted, and access can be restored at any time.
      </p>

      {suspendState.error ? (
        <p className="form-error" role="alert">{suspendState.error}</p>
      ) : null}
      {suspendState.success ? (
        <p className="form-success" role="status">{suspendState.success}</p>
      ) : null}

      <div className="form-actions">
        <button className="btn btn--danger" type="button" onClick={() => setConfirming(true)}>
          Suspend company
        </button>
      </div>

      <ConfirmDialog
        open={confirming}
        title={`Suspend ${tenant.name}?`}
        description="Every user of this company will be signed out of new requests and blocked from signing in. Data is kept."
        confirmLabel="Suspend company"
        pendingLabel="Suspending..."
        tone="danger"
        pending={suspendPending}
        onCancel={() => setConfirming(false)}
      />
    </form>
  );
}