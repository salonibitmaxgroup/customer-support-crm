"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type {
  CreateAdministratorInput,
  CreateTenantInput,
  PlatformAdministratorSummary,
  PlatformTenantSummary,
  UpdateTenantInput,
} from "@crm/contracts";
import { ApiError, apiFetch } from "@/lib/api";

/** Shared state for every platform administration form. */
export interface PlatformActionState {
  error?: string;
  success?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function toActionState(error: unknown): PlatformActionState {
  if (error instanceof ApiError) {
    if (error.statusCode === 401) {
      return { error: "Your session expired. Please sign in again." };
    }
    if (error.statusCode === 403) {
      return { error: "You are not allowed to perform this action." };
    }
    return { error: error.message };
  }
  return { error: "Something went wrong. Please try again." };
}

function text(formData: FormData, field: string): string {
  return String(formData.get(field) ?? "").trim();
}

function revalidatePlatform(): void {
  revalidatePath("/super-admin");
  revalidatePath("/super-admin/companies");
  revalidatePath("/super-admin/administrators");
  revalidatePath("/super-admin/users");
  revalidatePath("/super-admin/audit-logs");
}

/** POST /api/platform/tenants, optionally with the first company admin. */
export async function createTenantAction(
  _state: PlatformActionState,
  formData: FormData,
): Promise<PlatformActionState> {
  const name = text(formData, "name");
  const slug = text(formData, "slug").toLowerCase();
  const adminName = text(formData, "adminName");
  const adminEmail = text(formData, "adminEmail").toLowerCase();
  const adminPassword = String(formData.get("adminPassword") ?? "");

  if (!name) return { error: "Company name is required." };
  if (name.length > 120) return { error: "Company name must be 120 characters or fewer." };
  if (!SLUG_PATTERN.test(slug)) {
    return { error: "Use a lowercase slug such as acme-support." };
  }
  if (slug.length > 60) return { error: "Slug must be 60 characters or fewer." };

  const wantsAdmin = Boolean(adminName || adminEmail || adminPassword);
  if (wantsAdmin) {
    if (!adminName) return { error: "Administrator name is required." };
    if (adminName.length > 120) {
      return { error: "Administrator name must be 120 characters or fewer." };
    }
    if (!EMAIL_PATTERN.test(adminEmail)) {
      return { error: "Enter a valid administrator email address." };
    }
    if (adminPassword.length < 8) {
      return { error: "Administrator password must be at least 8 characters." };
    }
  }

  const input: CreateTenantInput = {
    name,
    slug,
    ...(wantsAdmin
      ? { admin: { name: adminName, email: adminEmail, password: adminPassword } }
      : {}),
  };

  let created: PlatformTenantSummary;
  try {
    created = await apiFetch<PlatformTenantSummary>("/api/platform/tenants", {
      method: "POST",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePlatform();
  redirect(`/super-admin/companies/${created.id}`);
}

/** PATCH /api/platform/tenants/:id */
export async function updateTenantAction(
  tenantId: string,
  _state: PlatformActionState,
  formData: FormData,
): Promise<PlatformActionState> {
  const input: UpdateTenantInput = {};
  const name = text(formData, "name");
  const slug = text(formData, "slug").toLowerCase();

  if (name) input.name = name;
  if (slug) input.slug = slug;

  if (input.name !== undefined && input.name.length > 120) {
    return { error: "Company name must be 120 characters or fewer." };
  }
  if (input.slug !== undefined && !SLUG_PATTERN.test(input.slug)) {
    return { error: "Use a lowercase slug such as acme-support." };
  }
  if (Object.keys(input).length === 0) {
    return { error: "Change at least one field before saving." };
  }

  try {
    await apiFetch<PlatformTenantSummary>(`/api/platform/tenants/${tenantId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePlatform();
  revalidatePath(`/super-admin/companies/${tenantId}`);
  return { success: "Company updated." };
}

/** POST /api/platform/tenants/:id/suspend or /reactivate */
export async function setTenantStatusAction(
  tenantId: string,
  status: "suspend" | "reactivate",
  _state: PlatformActionState,
  _formData: FormData,
): Promise<PlatformActionState> {
  try {
    await apiFetch<PlatformTenantSummary>(`/api/platform/tenants/${tenantId}/${status}`, {
      method: "POST",
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePlatform();
  revalidatePath(`/super-admin/companies/${tenantId}`);
  return {
    success: status === "suspend" ? "Company suspended." : "Company reactivated.",
  };
}

/** POST /api/platform/administrators */
export async function createAdministratorAction(
  _state: PlatformActionState,
  formData: FormData,
): Promise<PlatformActionState> {
  const tenantId = text(formData, "tenantId");
  const name = text(formData, "name");
  const email = text(formData, "email").toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!tenantId) return { error: "Select a company." };
  if (!name) return { error: "Name is required." };
  if (name.length > 120) return { error: "Name must be 120 characters or fewer." };
  if (!EMAIL_PATTERN.test(email)) return { error: "Enter a valid email address." };
  if (password.length < 8) return { error: "Password must be at least 8 characters." };

  const input: CreateAdministratorInput = { tenantId, name, email, password };

  let created: PlatformAdministratorSummary;
  try {
    created = await apiFetch<PlatformAdministratorSummary>("/api/platform/administrators", {
      method: "POST",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePlatform();
  redirect(`/super-admin/administrators/${created.id}`);
}

/** PATCH /api/platform/administrators/:id - activate or deactivate. */
export async function updateAdministratorAction(
  userId: string,
  _state: PlatformActionState,
  formData: FormData,
): Promise<PlatformActionState> {
  const status = text(formData, "status");
  if (status !== "ACTIVE" && status !== "SUSPENDED") {
    return { error: "Choose an account status." };
  }

  try {
    await apiFetch<PlatformAdministratorSummary>(
      `/api/platform/administrators/${userId}`,
      { method: "PATCH", body: JSON.stringify({ status }) },
    );
  } catch (error) {
    return toActionState(error);
  }

  revalidatePlatform();
  revalidatePath(`/super-admin/administrators/${userId}`);
  return { success: status === "ACTIVE" ? "Administrator activated." : "Administrator deactivated." };
}