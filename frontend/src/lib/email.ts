import type {
  EmailConfigurationStatus,
  EmailOperationResult,
  UpdateNotificationPreferencesInput,
} from "@crm/contracts";
import { apiFetch } from "./api";

export async function getEmailConfiguration(): Promise<EmailConfigurationStatus> {
  return apiFetch<EmailConfigurationStatus>("/api/email/config");
}

export async function saveNotificationPreferences(
  input: UpdateNotificationPreferencesInput,
): Promise<EmailConfigurationStatus> {
  return apiFetch<EmailConfigurationStatus>("/api/email/notifications", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function testEmailConnection(): Promise<EmailOperationResult> {
  return apiFetch<EmailOperationResult>("/api/email/test-connection", { method: "POST" });
}

export async function sendTestEmail(to?: string): Promise<EmailOperationResult> {
  return apiFetch<EmailOperationResult>("/api/email/test", {
    method: "POST",
    body: JSON.stringify(to === undefined ? {} : { to }),
  });
}
