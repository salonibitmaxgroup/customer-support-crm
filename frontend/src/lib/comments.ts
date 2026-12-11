import type { PaginatedCommentsResponse } from "@crm/contracts";
import { apiFetch } from "./api";

export interface CommentListParams {
  page?: number;
  limit?: number;
}

export async function listComments(
  ticketId: string,
  query: CommentListParams = {},
): Promise<PaginatedCommentsResponse> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  const queryString = params.toString();
  return apiFetch<PaginatedCommentsResponse>(
    `/api/tickets/${encodeURIComponent(ticketId)}/comments${queryString.length > 0 ? `?${queryString}` : ""}`,
  );
}
