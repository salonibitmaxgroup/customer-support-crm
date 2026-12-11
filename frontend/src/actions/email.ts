"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type {
  EmailConfigurationStatus,
  EmailOperationResult,
  GoogleAuthorizationResponse,
  SaveSmtpConfigurationInput,
} from "@crm/contracts";
import { ApiError, apiFetch } from "@/lib/api";

export interface EmailActionState {
  error?: string;
  success?: string;
  /** Safe diagnostic lines (message id, accepted/rejected counts). */
  details?: string[];
}

function toActionState(error: unknown): EmailActionState {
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

/** PATCH /api/email/notifications (tenant-specific preferences). */
export async function saveNotificationsAction(
  _state: EmailActionState,
  formData: FormData,
): Promise<EmailActionState> {
  try {
    await apiFetch<EmailConfigurationStatus>("/api/email/notifications", {
      method: "PATCH",
      body: JSON.stringify({
        ticketCreated: formData.get("ticketCreated") === "on",
        ticketAssigned: formData.get("ticketAssigned") === "on",
        publicReply: formData.get("publicReply") === "on",
        statusChanged: formData.get("statusChanged") === "on",
        priorityChanged: formData.get("priorityChanged") === "on",
      }),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath("/settings/email");
  return { success: "Notification preferences saved." };
}

/** PATCH /api/email/smtp (tenant SMTP mailbox). */
export async function saveSmtpAction(
  _state: EmailActionState,
  formData: FormData,
): Promise<EmailActionState> {
  const port = Number.parseInt(String(formData.get("port") ?? ""), 10);
  if (!Number.isFinite(port) || port < 1 || port > 65535) {
    return { error: "Enter a valid SMTP port." };
  }

  const input: SaveSmtpConfigurationInput = {
    host: String(formData.get("host") ?? "").trim(),
    port,
    secure: formData.get("secure") === "on",
    requireTLS: formData.get("requireTLS") === "on",
    fromEmail: String(formData.get("fromEmail") ?? "").trim(),
  };
  const user = optionalValue(formData, "user");
  if (user !== undefined) input.user = user;
  const password = optionalValue(formData, "password");
  if (password !== undefined) input.password = password;
  const fromName = optionalValue(formData, "fromName");
  if (fromName !== undefined) input.fromName = fromName;

  try {
    await apiFetch<EmailConfigurationStatus>("/api/email/smtp", {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath("/settings/email");
  return { success: "SMTP settings saved. Run a connection test next." };
}

/** GET /api/email/google/authorize, then redirect to Google. */
export async function connectGoogleAction(
  _state: EmailActionState,
  _formData: FormData,
): Promise<EmailActionState> {
  let authorizationUrl: string;
  try {
    const result = await apiFetch<GoogleAuthorizationResponse>(
      "/api/email/google/authorize",
    );
    authorizationUrl = result.authorizationUrl;
  } catch (error) {
    return toActionState(error);
  }

  redirect(authorizationUrl);
}

/** POST /api/email/google/disconnect */
export async function disconnectGoogleAction(
  _state: EmailActionState,
  _formData: FormData,
): Promise<EmailActionState> {
  try {
    await apiFetch<EmailConfigurationStatus>("/api/email/google/disconnect", {
      method: "POST",
    });
  } catch (error) {
    return toActionState(error);
  }

  revalidatePath("/settings/email");
  return { success: "Google account disconnected." };
}

/** POST /api/email/test-connection */
export async function testConnectionAction(
  _state: EmailActionState,
  _formData: FormData,
): Promise<EmailActionState> {
  try {
    const result = await apiFetch<EmailOperationResult>("/api/email/test-connection", {
      method: "POST",
    });
    return result.ok ? { success: result.message } : { error: result.message };
  } catch (error) {
    return toActionState(error);
  }
}

/** POST /api/email/test */
export async function sendTestEmailAction(
  _state: EmailActionState,
  formData: FormData,
): Promise<EmailActionState> {
  const to = optionalValue(formData, "to");

  let result: EmailOperationResult;
  try {
    result = await apiFetch<EmailOperationResult>("/api/email/test", {
      method: "POST",
      body: JSON.stringify(to === undefined ? {} : { to }),
    });
  } catch (error) {
    return toActionState(error);
  }

  const details: string[] = [];
  if (result.messageId) details.push("Message ID: " + result.messageId);
  if (result.acceptedCount !== undefined) {
    details.push("Accepted recipients: " + result.acceptedCount);
  }
  if (result.rejectedCount !== undefined) {
    details.push("Rejected recipients: " + result.rejectedCount);
  }
  if (result.rejectedRecipients && result.rejectedRecipients.length > 0) {
    details.push("Rejected: " + result.rejectedRecipients.join(", "));
  }
  if (result.responseCode !== undefined) {
    details.push("SMTP response code: " + result.responseCode);
  }

  return result.ok
    ? { success: result.message, ...(details.length === 0 ? {} : { details }) }
    : { error: result.message, ...(details.length === 0 ? {} : { details }) };
}
