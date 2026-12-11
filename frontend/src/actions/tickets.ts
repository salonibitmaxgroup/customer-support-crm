"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type {
  CreateTicketInput,
  TicketChannel,
  TicketPriority,
  TicketResponse,
  TicketStatus,
  UpdateTicketInput,
} from "@crm/contracts";
import { ApiError, apiFetch } from "@/lib/api";

/** State shared by every ticket form. */
export interface TicketActionState {
  error?: string;
  success?: string;
}

const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;
const MAX_SUBJECT_LENGTH = 160;
const MAX_DESCRIPTION_LENGTH = 10000;

function toActionState(error: unknown): TicketActionState {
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

/** POST /api/tickets, then open the new ticket. Customers and admins. */
export async function createTicketAction(
  _state: TicketActionState,
  formData: FormData,
): Promise<TicketActionState> {
  const subject = String(formData.get("subject") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const priority = optionalValue(formData, "priority") as TicketPriority | undefined;
  const channel = optionalValue(formData, "channel") as TicketChannel | undefined;

  if (!subject) return { error: "Subject is required." };
  if (subject.length > MAX_SUBJECT_LENGTH) {
    return { error: `Subject must be ${MAX_SUBJECT_LENGTH} characters or fewer.` };
  }
  if (!description) return { error: "Description is required." };
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    return { error: `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.` };
  }

  const customerId = optionalValue(formData, "customerId");
  if (customerId !== undefined && !OBJECT_ID_PATTERN.test(customerId)) {
    return { error: "Select a valid customer." };
  }

  const input: CreateTicketInput = { subject, description };
  if (priority) input.priority = priority;
  if (channel) input.channel = channel;
  if (customerId) input.customerId = customerId;

  let ticket: TicketResponse;
  try {
    ticket = await apiFetch<TicketResponse>("/api/tickets", {
      method: "POST",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath("/tickets");
  redirect(`/tickets/${ticket.id}`);
}

/** PATCH /api/tickets/:id with the fields the form sent. */
export async function updateTicketAction(
  ticketId: string,
  _state: TicketActionState,
  formData: FormData,
): Promise<TicketActionState> {
  const input: UpdateTicketInput = {};

  const subject = optionalValue(formData, "subject");
  if (subject !== undefined) input.subject = subject;

  const description = optionalValue(formData, "description");
  if (description !== undefined) input.description = description;

  const priority = optionalValue(formData, "priority") as TicketPriority | undefined;
  if (priority !== undefined) input.priority = priority;

  const status = optionalValue(formData, "status") as TicketStatus | undefined;
  if (status !== undefined) input.status = status;

  if (input.subject !== undefined && input.subject.length > MAX_SUBJECT_LENGTH) {
    return { error: `Subject must be ${MAX_SUBJECT_LENGTH} characters or fewer.` };
  }
  if (input.description !== undefined && input.description.length > MAX_DESCRIPTION_LENGTH) {
    return { error: `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.` };
  }
  if (Object.keys(input).length === 0) {
    return { error: "Change at least one field before saving." };
  }

  try {
    await apiFetch<TicketResponse>(`/api/tickets/${ticketId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath(`/tickets/${ticketId}`);
  revalidatePath("/tickets");
  return { success: "Ticket updated." };
}

/** PATCH /api/tickets/:id/assign. Admins only. */
export async function assignTicketAction(
  ticketId: string,
  _state: TicketActionState,
  formData: FormData,
): Promise<TicketActionState> {
  const assignedAgentId = String(formData.get("assignedAgentId") ?? "").trim();

  if (!OBJECT_ID_PATTERN.test(assignedAgentId)) {
    return { error: "Enter a valid 24-character agent id." };
  }

  try {
    await apiFetch<TicketResponse>(`/api/tickets/${ticketId}/assign`, {
      method: "PATCH",
      body: JSON.stringify({ assignedAgentId }),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath(`/tickets/${ticketId}`);
  revalidatePath("/tickets");
  return { success: "Ticket assigned." };
}

