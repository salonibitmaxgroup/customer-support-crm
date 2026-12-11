import type { PaginatedActivitiesResponse } from "@crm/contracts";
import { apiFetch } from "./api";

export interface ActivityListParams {
  page?: number;
  limit?: number;
}

export async function listTicketActivities(
  ticketId: string,
  query: ActivityListParams = {},
): Promise<PaginatedActivitiesResponse> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  const queryString = params.toString();
  return apiFetch<PaginatedActivitiesResponse>(
    `/api/tickets/${encodeURIComponent(ticketId)}/activities${queryString.length > 0 ? `?${queryString}` : ""}`,
  );
}
