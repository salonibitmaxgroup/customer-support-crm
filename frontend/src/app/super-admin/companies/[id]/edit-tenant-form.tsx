"use client";

import { useActionState } from "react";
import type { PlatformTenantSummary } from "@crm/contracts";
import { updateTenantAction, type PlatformActionState } from "@/actions/platform";

const initialState: PlatformActionState = {};

export function EditTenantForm({ tenant }: { tenant: PlatformTenantSummary }) {
  const [state, formAction, pending] = useActionState(
    updateTenantAction.bind(null, tenant.id),
    initialState,
  );

  return (
    <form className="form" action={formAction}>
      <div className="field">
        <label className="label" htmlFor="name">Company name</label>
        <input id="name" name="name" className="input" maxLength={120}
          defaultValue={tenant.name} required />
      </div>

      <div className="field">
        <label className="label" htmlFor="slug">Tenant slug</label>
        <input id="slug" name="slug" className="input" maxLength={60}
          pattern="[a-z0-9]+(?:-[a-z0-9]+)*" defaultValue={tenant.slug}
          autoCapitalize="none" spellCheck={false} required />
        <p className="form-hint">
          Changing the slug changes what company users type at sign-in.
        </p>
      </div>

      {state.error ? <p className="form-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="form-success" role="status">{state.success}</p> : null}

      <div className="form-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save company"}
        </button>
      </div>
    </form>
  );
}