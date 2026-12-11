"use client";

import { useActionState } from "react";
import Link from "next/link";
import type { PlatformTenantSummary } from "@crm/contracts";
import { createAdministratorAction, type PlatformActionState } from "@/actions/platform";

const initialState: PlatformActionState = {};

export function CreateAdministratorForm({ companies }: { companies: PlatformTenantSummary[] }) {
  const [state, formAction, pending] = useActionState(
    createAdministratorAction,
    initialState,
  );

  return (
    <form className="form" action={formAction}>
      <div className="field">
        <label className="label" htmlFor="tenantId">Company</label>
        <select id="tenantId" name="tenantId" className="select" required defaultValue="">
          <option value="" disabled>Select a company</option>
          {companies.map((company) => (
            <option key={company.id} value={company.id}>
              {company.name} ({company.slug})
            </option>
          ))}
        </select>
        <p className="form-hint">
          The administrator is assigned to this company on the server.
        </p>
      </div>

      <div className="field">
        <label className="label" htmlFor="name">Full name</label>
        <input id="name" name="name" className="input" maxLength={120} required
          autoComplete="name" />
      </div>

      <div className="field">
        <label className="label" htmlFor="email">Email</label>
        <input id="email" name="email" className="input" type="email" required
          autoComplete="email" />
      </div>

      <div className="field">
        <label className="label" htmlFor="password">Temporary password</label>
        <input id="password" name="password" className="input" type="password" minLength={8}
          required autoComplete="new-password" />
        <p className="form-hint">
          At least 8 characters. Share it through a secure channel.
        </p>
      </div>

      {state.error ? <p className="form-error" role="alert">{state.error}</p> : null}

      <div className="form-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Creating..." : "Create administrator"}
        </button>
        <Link className="btn btn--ghost" href="/super-admin/administrators">Cancel</Link>
      </div>
    </form>
  );
}