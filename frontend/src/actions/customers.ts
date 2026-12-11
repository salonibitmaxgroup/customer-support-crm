"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type {
  CreateCustomerInput,
  CustomerResponse,
  CustomerStatus,
  UpdateCustomerInput,
} from "@crm/contracts";
import { ApiError, apiFetch } from "@/lib/api";

/** State shared by every customer form. */
export interface CustomerActionState {
  error?: string;
  success?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function toActionState(error: unknown): CustomerActionState {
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

function optionalValue(formData: FormData, field: string): string | undefined {
  const value = formData.get(field);
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** POST /api/customers, then open the customer list. Admins only. */
export async function createCustomerAction(
  _state: CustomerActionState,
  formData: FormData,
): Promise<CustomerActionState> {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!name) return { error: "Name is required." };
  if (name.length > 120) return { error: "Name must be 120 characters or fewer." };
  if (!EMAIL_PATTERN.test(email)) return { error: "Enter a valid email address." };
  if (password.length < 8) return { error: "Password must be at least 8 characters." };

  const input: CreateCustomerInput = { name, email, password };

  try {
    await apiFetch<CustomerResponse>("/api/customers", {
      method: "POST",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath("/customers");
  redirect("/customers");
}

/** PATCH /api/customers/:id with the fields the form sent. Admins only. */
export async function updateCustomerAction(
  customerId: string,
  _state: CustomerActionState,
  formData: FormData,
): Promise<CustomerActionState> {
  const input: UpdateCustomerInput = {};

  const name = optionalValue(formData, "name");
  if (name !== undefined) input.name = name;

  const email = optionalValue(formData, "email")?.toLowerCase();
  if (email !== undefined) {
    if (!EMAIL_PATTERN.test(email)) return { error: "Enter a valid email address." };
    input.email = email;
  }

  const status = optionalValue(formData, "status") as CustomerStatus | undefined;
  if (status !== undefined) input.status = status;

  if (input.name !== undefined && input.name.length > 120) {
    return { error: "Name must be 120 characters or fewer." };
  }
  if (Object.keys(input).length === 0) {
    return { error: "Change at least one field before saving." };
  }

  try {
    await apiFetch<CustomerResponse>(`/api/customers/${customerId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/customers");
  return { success: "Customer updated." };
}

/** DELETE /api/customers/:id (soft deactivation). Admins only. */
export async function deactivateCustomerAction(
  customerId: string,
  _state: CustomerActionState,
  _formData: FormData,
): Promise<CustomerActionState> {
  try {
    await apiFetch<CustomerResponse>(`/api/customers/${customerId}`, { method: "DELETE" });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/customers");
  return { success: "Customer deactivated." };
}
