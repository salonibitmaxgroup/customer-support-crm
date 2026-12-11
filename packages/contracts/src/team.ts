/** Shared Team contracts for tenant support teams. */

export type TeamStatus = "ACTIVE" | "INACTIVE";

export interface TeamMemberSummary {
  id: string;
  name: string;
  email: string;
  status: "ACTIVE" | "SUSPENDED";
  openTickets: number;
}

export interface TeamResponse {
  id: string;
  tenantId: string;
  name: string;
  description?: string;
  status: TeamStatus;
  memberCount: number;
  openTickets: number;
  members?: TeamMemberSummary[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateTeamInput {
  name: string;
  description?: string;
  memberIds?: string[];
}

export interface UpdateTeamInput {
  name?: string;
  description?: string;
  status?: TeamStatus;
}

export interface TeamListQuery {
  page?: number;
  limit?: number;
  status?: TeamStatus;
  search?: string;
}

export interface PaginatedTeamsResponse {
  items: TeamResponse[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
