"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type {
  AdminManageableRole,
  AdminUserResponse,
  CreateAdminUserInput,
  EmailOperationResult,
  PriorityRoutingRule,
  ChannelRoutingRule,
  RoutingAssignmentMode,
  RoutingSettingsResponse,
  TeamResponse,
  TicketPriority,
  TicketResponse,
  TicketStatus,
  UnassignedHandling,
  UpdateAdminUserInput,
  UpdateRoutingSettingsInput,
} from "@crm/contracts";
import { ApiError, apiFetch } from "@/lib/api";

export interface AdminActionState {
  error?: string;
  success?: string;
  details?: string[];
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;

function toActionState(error: unknown): AdminActionState {
  if (error instanceof ApiError) {
    if (error.statusCode === 401) return { error: "Your session expired. Please sign in again." };
    if (error.statusCode === 403) return { error: "You are not allowed to perform this action." };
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

function requiredValue(formData: FormData, field: string): string {
  return String(formData.get(field) ?? "").trim();
}

/* ---------------------------------------------------------------- Users */

export async function createAdminUserAction(
  _state: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const name = requiredValue(formData, "name");
  const email = requiredValue(formData, "email").toLowerCase();
  const password = String(formData.get("password") ?? "");
  const role = requiredValue(formData, "role") as AdminManageableRole;

  if (!name) return { error: "Name is required." };
  if (name.length > 120) return { error: "Name must be 120 characters or fewer." };
  if (!EMAIL_PATTERN.test(email)) return { error: "Enter a valid email address." };
  if (password.length < 8) return { error: "Password must be at least 8 characters." };
  if (!["ADMIN", "AGENT", "CUSTOMER"].includes(role)) return { error: "Select a valid role." };

  const input: CreateAdminUserInput = { name, email, password, role };
  try {
    await apiFetch<AdminUserResponse>("/api/admin/users", {
      method: "POST",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath("/admin/users");
  redirect("/admin/users");
}

export async function updateAdminUserAction(
  userId: string,
  _state: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const input: UpdateAdminUserInput = {};
  const name = optionalValue(formData, "name");
  const email = optionalValue(formData, "email")?.toLowerCase();
  const role = optionalValue(formData, "role") as AdminManageableRole | undefined;
  const status = optionalValue(formData, "status") as "ACTIVE" | "SUSPENDED" | undefined;

  if (name !== undefined) input.name = name;
  if (email !== undefined) {
    if (!EMAIL_PATTERN.test(email)) return { error: "Enter a valid email address." };
    input.email = email;
  }
  if (role !== undefined) input.role = role;
  if (status !== undefined) input.status = status;
  if (Object.keys(input).length === 0) return { error: "Change at least one field before saving." };

  try {
    await apiFetch<AdminUserResponse>(`/api/admin/users/${userId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath(`/admin/users/${userId}`);
  revalidatePath("/admin/users");
  return { success: "User updated." };
}

export async function setAdminUserStatusAction(
  userId: string,
  _state: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const status = requiredValue(formData, "status");
  if (status !== "ACTIVE" && status !== "SUSPENDED") return { error: "Select a valid status." };
  try {
    await apiFetch<AdminUserResponse>(`/api/admin/users/${userId}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidatePath(`/admin/users/${userId}`);
  revalidatePath("/admin/users");
  return { success: status === "ACTIVE" ? "User activated." : "User deactivated." };
}

export async function resetAdminUserPasswordAction(
  userId: string,
  _state: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const password = String(formData.get("password") ?? "");
  if (password.length < 8) return { error: "Password must be at least 8 characters." };
  try {
    await apiFetch<{ ok: boolean }>(`/api/admin/users/${userId}/password`, {
      method: "POST",
      body: JSON.stringify({ password }),
    });
  } catch (error) {
    return toActionState(error);
  }
  return { success: "Password reset. Existing sessions were signed out." };
}

/* ---------------------------------------------------------------- Teams */

export async function createTeamAction(
  _state: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const name = requiredValue(formData, "name");
  const description = optionalValue(formData, "description");
  if (!name) return { error: "Team name is required." };
  if (name.length > 120) return { error: "Team name must be 120 characters or fewer." };

  let team: TeamResponse;
  try {
    team = await apiFetch<TeamResponse>("/api/admin/teams", {
      method: "POST",
      body: JSON.stringify({ name, ...(description ? { description } : {}) }),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath("/admin/teams");
  redirect(`/admin/teams/${team.id}`);
}

export async function updateTeamAction(
  teamId: string,
  _state: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const name = optionalValue(formData, "name");
  const description = optionalValue(formData, "description");
  const status = optionalValue(formData, "status") as "ACTIVE" | "INACTIVE" | undefined;
  const input: { name?: string; description?: string; status?: "ACTIVE" | "INACTIVE" } = {};
  if (name !== undefined) input.name = name;
  if (description !== undefined) input.description = description;
  if (status !== undefined) input.status = status;
  if (Object.keys(input).length === 0) return { error: "Change at least one field before saving." };

  try {
    await apiFetch<TeamResponse>(`/api/admin/teams/${teamId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidatePath(`/admin/teams/${teamId}`);
  revalidatePath("/admin/teams");
  return { success: "Team updated." };
}

export async function addTeamMemberAction(
  teamId: string,
  _state: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const agentId = requiredValue(formData, "agentId");
  if (!OBJECT_ID_PATTERN.test(agentId)) return { error: "Select an active agent." };
  try {
    await apiFetch<TeamResponse>(`/api/admin/teams/${teamId}/members`, {
      method: "POST",
      body: JSON.stringify({ agentId }),
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidatePath(`/admin/teams/${teamId}`);
  return { success: "Agent added to the team." };
}

export async function removeTeamMemberAction(
  teamId: string,
  agentId: string,
  _state: AdminActionState,
  _formData: FormData,
): Promise<AdminActionState> {
  try {
    await apiFetch<TeamResponse>(
      `/api/admin/teams/${teamId}/members/${encodeURIComponent(agentId)}`,
      { method: "DELETE" },
    );
  } catch (error) {
    return toActionState(error);
  }
  revalidatePath(`/admin/teams/${teamId}`);
  return { success: "Agent removed from the team." };
}

/* ------------------------------------------------------------- Mailbox */

export async function toggleMailboxAction(
  _state: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const enabled = formData.get("enabled") === "true";
  try {
    await apiFetch("/api/admin/mailboxes", {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidatePath("/admin/mailboxes");
  return { success: enabled ? "Mailbox enabled." : "Mailbox disabled." };
}

export async function testMailboxAction(
  _state: AdminActionState,
  _formData: FormData,
): Promise<AdminActionState> {
  try {
    const result = await apiFetch<EmailOperationResult>("/api/admin/mailboxes/test", {
      method: "POST",
    });
    return {
      success: result.ok ? "Connection test passed." : "Connection test failed.",
      error: result.ok ? undefined : result.message,
    };
  } catch (error) {
    return toActionState(error);
  }
}

/* -------------------------------------------------------------- Routing */

const PRIORITIES: TicketPriority[] = ["LOW", "NORMAL", "HIGH", "URGENT"];
const CHANNELS = ["WEB", "EMAIL", "CHAT"] as const;

function routingTarget(formData: FormData, prefix: string): { agentId?: string; teamId?: string } {
  const agentId = optionalValue(formData, `${prefix}AgentId`);
  const teamId = optionalValue(formData, `${prefix}TeamId`);
  const target: { agentId?: string; teamId?: string } = {};
  if (agentId) target.agentId = agentId;
  else if (teamId) target.teamId = teamId;
  return target;
}

export async function saveRoutingAction(
  _state: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const defaultAssignment = requiredValue(formData, "defaultAssignment") as RoutingAssignmentMode;
  const unassignedHandling = requiredValue(formData, "unassignedHandling") as UnassignedHandling;
  const defaultAgentId = optionalValue(formData, "defaultAgentId");
  const defaultTeamId = optionalValue(formData, "defaultTeamId");

  if (!["MANUAL", "DEFAULT_AGENT", "DEFAULT_TEAM"].includes(defaultAssignment)) {
    return { error: "Select a valid default assignment mode." };
  }
  if (!["QUEUE", "ASSIGN_DEFAULT"].includes(unassignedHandling)) {
    return { error: "Select a valid unassigned ticket policy." };
  }
  if (defaultAssignment === "DEFAULT_AGENT" && !defaultAgentId) {
    return { error: "Select a default agent." };
  }
  if (defaultAssignment === "DEFAULT_TEAM" && !defaultTeamId) {
    return { error: "Select a default team." };
  }

  const priorityRules: PriorityRoutingRule[] = [];
  for (const priority of PRIORITIES) {
    const target = routingTarget(formData, `priority_${priority}_`);
    if (target.agentId || target.teamId) priorityRules.push({ priority, ...target });
  }
  const channelRules: ChannelRoutingRule[] = [];
  for (const channel of CHANNELS) {
    const target = routingTarget(formData, `channel_${channel}_`);
    if (target.agentId || target.teamId) channelRules.push({ channel, ...target });
  }

  const input: UpdateRoutingSettingsInput = {
    defaultAssignment,
    unassignedHandling,
    priorityRules,
    channelRules,
    ...(defaultAgentId ? { defaultAgentId } : {}),
    ...(defaultTeamId ? { defaultTeamId } : {}),
  };

  try {
    await apiFetch<RoutingSettingsResponse>("/api/admin/routing", {
      method: "PUT",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidatePath("/admin/routing");
  return { success: "Routing settings saved." };
}

/* -------------------------------------------------------------- Tickets */

export async function assignAdminTicketAction(
  ticketId: string,
  _state: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const assignedAgentId = requiredValue(formData, "assignedAgentId");
  if (!OBJECT_ID_PATTERN.test(assignedAgentId)) return { error: "Select an active agent." };
  try {
    await apiFetch<TicketResponse>(`/api/tickets/${ticketId}/assign`, {
      method: "PATCH",
      body: JSON.stringify({ assignedAgentId }),
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidatePath(`/admin/tickets/${ticketId}`);
  revalidatePath("/admin/tickets");
  return { success: "Ticket assigned." };
}

export async function unassignAdminTicketAction(
  ticketId: string,
  _state: AdminActionState,
  _formData: FormData,
): Promise<AdminActionState> {
  try {
    await apiFetch<TicketResponse>(`/api/admin/tickets/${ticketId}/unassign`, {
      method: "PATCH",
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidatePath(`/admin/tickets/${ticketId}`);
  revalidatePath("/admin/tickets");
  return { success: "Ticket unassigned." };
}

export async function updateAdminTicketAction(
  ticketId: string,
  _state: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const status = optionalValue(formData, "status") as TicketStatus | undefined;
  const priority = optionalValue(formData, "priority") as TicketPriority | undefined;
  if (!status && !priority) return { error: "Change the status or priority." };
  const input: { status?: TicketStatus; priority?: TicketPriority } = {};
  if (status) input.status = status;
  if (priority) input.priority = priority;
  try {
    await apiFetch<TicketResponse>(`/api/tickets/${ticketId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }
  revalidatePath(`/admin/tickets/${ticketId}`);
  revalidatePath("/admin/tickets");
  return { success: "Ticket updated." };
}
