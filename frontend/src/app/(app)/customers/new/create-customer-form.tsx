"use client";

import Link from "next/link";
import { useActionState } from "react";
import { createCustomerAction, type CustomerActionState } from "@/actions/customers";

const initialState: CustomerActionState = {};

export function CreateCustomerForm() {
  const [state, formAction, pending] = useActionState(createCustomerAction, initialState);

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
          placeholder="Full name"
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
          placeholder="customer@example.com"
          maxLength={254}
          autoComplete="off"
          required
        />
      </div>

      <div className="field">
        <label className="label" htmlFor="password">
          Password
        </label>
        <input
          id="password"
          name="password"
          className="input"
          type="password"
          placeholder="At least 8 characters"
          minLength={8}
          autoComplete="new-password"
          required
        />
        <p className="form-hint">Share this password with the customer securely.</p>
      </div>

      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}

      <div className="form-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Creating..." : "Create customer"}
        </button>
        <Link className="btn btn--ghost" href="/customers">
          Cancel
        </Link>
      </div>
    </form>
  );
}
