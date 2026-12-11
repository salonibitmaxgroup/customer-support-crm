import type {
  AgentListQuery,
  AgentResponse,
  PaginatedAgentsResponse,
} from "@crm/contracts";
import { apiFetch } from "./api";

/** Turn a typed agent query into the API query string. */
export function buildAgentQuery(query: AgentListQuery): string {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.status) params.set("status", query.status);
  if (query.search) params.set("search", query.search);
  const queryString = params.toString();
  return queryString.length > 0 ? `?${queryString}` : "";
}

export async function listAgents(
  query: AgentListQuery = {},
): Promise<PaginatedAgentsResponse> {
  return apiFetch<PaginatedAgentsResponse>(`/api/agents${buildAgentQuery(query)}`);
}

export async function getAgent(id: string): Promise<AgentResponse> {
  return apiFetch<AgentResponse>(`/api/agents/${encodeURIComponent(id)}`);
}
