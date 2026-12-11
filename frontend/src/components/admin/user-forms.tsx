"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { AdminUserResponse } from "@crm/contracts";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  createAdminUserAction,
  resetAdminUserPasswordAction,
  setAdminUserStatusAction,
  updateAdminUserAction,
  type AdminActionState,
} from "@/actions/admin";

const initialState: AdminActionState = {};

function Feedback({ state }: { state: AdminActionState }) {
  if (!state.error && !state.success) return null;
  return (
    <>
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
    </>
  );
}

export function CreateUserForm() {
  const [state, formAction, pending] = useActionState(createAdminUserAction, initialState);
  return (
    <form className="form" action={formAction}>
      <div className="field">
        <label className="label" htmlFor="name">Name</label>
        <input id="name" name="name" className="input" maxLength={120} required />
      </div>
      <div className="field">
        <label className="label" htmlFor="email">Email</label>
        <input id="email" name="email" type="email" className="input" maxLength={254} autoComplete="off" required />
      </div>
      <div className="field">
        <label className="label" htmlFor="password">Temporary password</label>
        <input id="password" name="password" type="password" className="input" minLength={8} autoComplete="new-password" required />
        <p className="form-hint">Share it securely. The user can change it later.</p>
      </div>
      <div className="field">
        <label className="label" htmlFor="role">Role</label>
        <select id="role" name="role" className="select" defaultValue="AGENT" required>
          <option value="AGENT">Agent</option>
          <option value="CUSTOMER">Customer</option>
          <option value="ADMIN">Admin</option>
        </select>
        <p className="form-hint">Super Admin accounts can only be created on the platform panel.</p>
      </div>
      <Feedback state={state} />
      <div className="form-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Creating..." : "Create user"}
        </button>
        <Link className="btn btn--ghost" href="/admin/users">Cancel</Link>
      </div>
    </form>
  );
}

export function EditUserForm({ user }: { user: AdminUserResponse }) {
  const [state, formAction, pending] = useActionState(
    updateAdminUserAction.bind(null, user.id),
    initialState,
  );
  return (
    <form className="form" action={formAction}>
      <div className="field">
        <label className="label" htmlFor="edit-name">Name</label>
        <input id="edit-name" name="name" className="input" defaultValue={user.name} maxLength={120} required />
      </div>
      <div className="field">
        <label className="label" htmlFor="edit-email">Email</label>
        <input id="edit-email" name="email" type="email" className="input" defaultValue={user.email} maxLength={254} required />
      </div>
      <div className="field">
        <label className="label" htmlFor="edit-role">Role</label>
        <select id="edit-role" name="role" className="select" defaultValue={user.role}>
          <option value="ADMIN">Admin</option>
          <option value="AGENT">Agent</option>
          <option value="CUSTOMER">Customer</option>
        </select>
      </div>
      <div className="field">
        <label className="label" htmlFor="edit-status">Status</label>
        <select id="edit-status" name="status" className="select" defaultValue={user.status}>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
        </select>
      </div>
      <Feedback state={state} />
      <div className="form-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save changes"}
        </button>
      </div>
    </form>
  );
}

export function UserStatusForm({ user }: { user: AdminUserResponse }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(
    setAdminUserStatusAction.bind(null, user.id),
    initialState,
  );
  const nextStatus = user.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";

  return (
    <form action={formAction}>
      <input type="hidden" name="status" value={nextStatus} />
      <Feedback state={state} />
      <button
        className={user.status === "ACTIVE" ? "btn btn--danger" : "btn btn--primary"}
        type="button"
        onClick={() => setOpen(true)}
        disabled={pending}
      >
        {user.status === "ACTIVE" ? "Deactivate user" : "Activate user"}
      </button>
      <ConfirmDialog
        open={open}
        title={user.status === "ACTIVE" ? "Deactivate this user?" : "Activate this user?"}
        description={
          user.status === "ACTIVE"
            ? "The user will be signed out and cannot sign in until reactivated."
            : "The user will be able to sign in again."
        }
        confirmLabel={user.status === "ACTIVE" ? "Deactivate" : "Activate"}
        pendingLabel="Updating..."
        tone={user.status === "ACTIVE" ? "danger" : "primary"}
        pending={pending}
        onCancel={() => setOpen(false)}
      />
    </form>
  );
}

export function ResetPasswordForm({ user }: { user: AdminUserResponse }) {
  const [state, formAction, pending] = useActionState(
    resetAdminUserPasswordAction.bind(null, user.id),
    initialState,
  );
  return (
    <form className="form" action={formAction}>
      <div className="field">
        <label className="label" htmlFor="reset-password">New password</label>
        <input id="reset-password" name="password" type="password" className="input" minLength={8} autoComplete="new-password" required />
        <p className="form-hint">Existing sessions for this user are signed out immediately.</p>
      </div>
      <Feedback state={state} />
      <div className="form-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Resetting..." : "Reset password"}
        </button>
      </div>
    </form>
  );
}
