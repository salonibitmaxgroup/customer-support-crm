/**
 * Shared Agent contracts.
 *
 * Agents are Users with the AGENT role, so this module only describes the
 * public API shape. It stays independent of databases and frameworks.
 */

export type AgentStatus = "ACTIVE" | "SUSPENDED";

export interface CreateAgentInput {
  name: string;
  email: string;
  password: string;
}

export interface UpdateAgentInput {
  name?: string;
  email?: string;
  status?: AgentStatus;
}

export interface AgentResponse {
  id: string;
  tenantId?: string;
  name: string;
  email: string;
  status: AgentStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AgentListQuery {
  page?: number;
  limit?: number;
  status?: AgentStatus;
  search?: string;
}

export interface PaginatedAgentsResponse {
  items: AgentResponse[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
