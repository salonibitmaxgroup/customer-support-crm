"use server";

import { revalidatePath } from "next/cache";
import type { CommentResponse, CreateCommentInput } from "@crm/contracts";
import { ApiError, apiFetch } from "@/lib/api";

/** State shared by the comment form. */
export interface CommentActionState {
  error?: string;
  success?: string;
}

const MAX_BODY_LENGTH = 5000;

function toActionState(error: unknown): CommentActionState {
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

/** POST /api/tickets/:ticketId/comments. */
export async function createCommentAction(
  ticketId: string,
  _state: CommentActionState,
  formData: FormData,
): Promise<CommentActionState> {
  const body = String(formData.get("body") ?? "").trim();
  const visibilityValue = String(formData.get("visibility") ?? "").trim();

  if (!body) return { error: "Write a comment before sending." };
  if (body.length > MAX_BODY_LENGTH) {
    return { error: `Comment must be ${MAX_BODY_LENGTH} characters or fewer.` };
  }

  const input: CreateCommentInput = { body };
  if (visibilityValue === "PUBLIC" || visibilityValue === "INTERNAL") {
    input.visibility = visibilityValue;
  }

  try {
    await apiFetch<CommentResponse>(`/api/tickets/${encodeURIComponent(ticketId)}/comments`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath(`/tickets/${ticketId}`);
  return { success: "Comment added." };
}
