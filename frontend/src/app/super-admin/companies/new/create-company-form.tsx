"use client";

import { useActionState } from "react";
import Link from "next/link";
import { createTenantAction, type PlatformActionState } from "@/actions/platform";

const initialState: PlatformActionState = {};

export function CreateCompanyForm() {
  const [state, formAction, pending] = useActionState(createTenantAction, initialState);

  return (
    <form className="form" action={formAction}>
      <div className="field">
        <label className="label" htmlFor="name">Company name</label>
        <input id="name" name="name" className="input" maxLength={120} required
          autoComplete="organization" />
      </div>

      <div className="field">
        <label className="label" htmlFor="slug">Tenant slug</label>
        <input id="slug" name="slug" className="input" maxLength={60} required
          pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="acme-support"
          autoCapitalize="none" spellCheck={false} />
        <p className="form-hint">
          Lowercase letters, numbers and single hyphens. Company users type this slug
          when they sign in. It must be unique.
        </p>
      </div>

      <fieldset className="form-section">
        <legend className="form-section-title">
          First company administrator <span className="muted small">(optional)</span>
        </legend>
        <p className="form-hint">
          Create the company&apos;s first ADMIN account now, or add one later from
          Administrators.
        </p>

        <div className="field">
          <label className="label" htmlFor="adminName">Full name</label>
          <input id="adminName" name="adminName" className="input" maxLength={120}
            autoComplete="name" />
        </div>
        <div className="field">
          <label className="label" htmlFor="adminEmail">Email</label>
          <input id="adminEmail" name="adminEmail" className="input" type="email"
            autoComplete="email" />
        </div>
        <div className="field">
          <label className="label" htmlFor="adminPassword">Temporary password</label>
          <input id="adminPassword" name="adminPassword" className="input" type="password"
            minLength={8} autoComplete="new-password" />
          <p className="form-hint">
            At least 8 characters. Share it with the administrator through a secure channel.
          </p>
        </div>
      </fieldset>

      {state.error ? (
        <p className="form-error" role="alert">{state.error}</p>
      ) : null}

      <div className="form-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Creating..." : "Create company"}
        </button>
        <Link className="btn btn--ghost" href="/super-admin/companies">Cancel</Link>
      </div>
    </form>
  );
}