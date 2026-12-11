"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type {
  AgentResponse,
  AgentStatus,
  CreateAgentInput,
  UpdateAgentInput,
} from "@crm/contracts";
import { ApiError, apiFetch } from "@/lib/api";

/** State shared by every agent form. */
export interface AgentActionState {
  error?: string;
  success?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function toActionState(error: unknown): AgentActionState {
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

/** POST /api/agents, then open the agent list. Admins only. */
export async function createAgentAction(
  _state: AgentActionState,
  formData: FormData,
): Promise<AgentActionState> {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!name) return { error: "Name is required." };
  if (name.length > 120) return { error: "Name must be 120 characters or fewer." };
  if (!EMAIL_PATTERN.test(email)) return { error: "Enter a valid email address." };
  if (password.length < 8) return { error: "Password must be at least 8 characters." };

  const input: CreateAgentInput = { name, email, password };

  try {
    await apiFetch<AgentResponse>("/api/agents", {
      method: "POST",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath("/agents");
  redirect("/agents");
}

/** PATCH /api/agents/:id with the fields the form sent. Admins only. */
export async function updateAgentAction(
  agentId: string,
  _state: AgentActionState,
  formData: FormData,
): Promise<AgentActionState> {
  const input: UpdateAgentInput = {};

  const name = optionalValue(formData, "name");
  if (name !== undefined) input.name = name;

  const email = optionalValue(formData, "email")?.toLowerCase();
  if (email !== undefined) {
    if (!EMAIL_PATTERN.test(email)) return { error: "Enter a valid email address." };
    input.email = email;
  }

  const status = optionalValue(formData, "status") as AgentStatus | undefined;
  if (status !== undefined) input.status = status;

  if (input.name !== undefined && input.name.length > 120) {
    return { error: "Name must be 120 characters or fewer." };
  }
  if (Object.keys(input).length === 0) {
    return { error: "Change at least one field before saving." };
  }

  try {
    await apiFetch<AgentResponse>(`/api/agents/${agentId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath(`/agents/${agentId}`);
  revalidatePath("/agents");
  return { success: "Agent updated." };
}

/** DELETE /api/agents/:id (soft deactivation). Admins only. */
export async function deactivateAgentAction(
  agentId: string,
  _state: AgentActionState,
  _formData: FormData,
): Promise<AgentActionState> {
  try {
    await apiFetch<AgentResponse>(`/api/agents/${agentId}`, { method: "DELETE" });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath(`/agents/${agentId}`);
  revalidatePath("/agents");
  return { success: "Agent deactivated." };
}
