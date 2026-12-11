import type {
  PaginatedTicketsResponse,
  TicketListQuery,
  TicketResponse,
} from "@crm/contracts";
import { apiFetch } from "./api";

/** Turn a typed ticket query into the API query string. */
export function buildTicketQuery(query: TicketListQuery): string {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.status) params.set("status", query.status);
  if (query.priority) params.set("priority", query.priority);
  if (query.search) params.set("search", query.search);
  const queryString = params.toString();
  return queryString.length > 0 ? `?${queryString}` : "";
}

export async function listTickets(
  query: TicketListQuery = {},
): Promise<PaginatedTicketsResponse> {
  return apiFetch<PaginatedTicketsResponse>(`/api/tickets${buildTicketQuery(query)}`);
}

export async function getTicket(id: string): Promise<TicketResponse> {
  return apiFetch<TicketResponse>(`/api/tickets/${encodeURIComponent(id)}`);
}
