import type {
  AdminMailboxResponse,
  AdminOverviewResponse,
  AdminReportResponse,
  AdminUserListQuery,
  AdminUserResponse,
  PaginatedAdminUsersResponse,
  PaginatedTeamsResponse,
  PaginatedTicketsResponse,
  RolePermissionOverviewResponse,
  RoutingSettingsResponse,
  TeamListQuery,
  TeamResponse,
  TicketChannel,
  TicketPriority,
  TicketStatus,
} from "@crm/contracts";
import { apiFetch } from "./api";

export interface AdminOverviewQuery {
  from?: string;
  to?: string;
  groupBy?: "day" | "week" | "month";
}

export interface AdminReportQuery {
  from?: string;
  to?: string;
  groupBy?: "day" | "week" | "month";
}

export interface AdminTicketListQuery {
  page?: number;
  limit?: number;
  status?: TicketStatus;
  priority?: TicketPriority;
  channel?: TicketChannel;
  assignedAgentId?: string;
  unassigned?: boolean;
  search?: string;
  sortBy?: "createdAt" | "updatedAt";
  sortDir?: "asc" | "desc";
}

function queryString(values: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values as Record<string, unknown>)) {
    if (value === undefined) continue;
    params.set(key, String(value));
  }
  const result = params.toString();
  return result.length > 0 ? `?${result}` : "";
}

export function getAdminOverview(query: AdminOverviewQuery = {}): Promise<AdminOverviewResponse> {
  return apiFetch<AdminOverviewResponse>(`/api/admin/overview${queryString(query)}`);
}

export function getAdminReports(query: AdminReportQuery = {}): Promise<AdminReportResponse> {
  return apiFetch<AdminReportResponse>(`/api/admin/reports${queryString(query)}`);
}

export function getRoleOverview(): Promise<RolePermissionOverviewResponse> {
  return apiFetch<RolePermissionOverviewResponse>("/api/admin/roles");
}

export function listAdminUsers(query: AdminUserListQuery = {}): Promise<PaginatedAdminUsersResponse> {
  return apiFetch<PaginatedAdminUsersResponse>(`/api/admin/users${queryString(query)}`);
}

export function getAdminUser(id: string): Promise<AdminUserResponse> {
  return apiFetch<AdminUserResponse>(`/api/admin/users/${encodeURIComponent(id)}`);
}

export function listAdminTickets(
  query: AdminTicketListQuery = {},
): Promise<PaginatedTicketsResponse> {
  return apiFetch<PaginatedTicketsResponse>(`/api/admin/tickets${queryString(query)}`);
}

export function listTeams(query: TeamListQuery = {}): Promise<PaginatedTeamsResponse> {
  return apiFetch<PaginatedTeamsResponse>(`/api/admin/teams${queryString(query)}`);
}

export function getTeam(id: string): Promise<TeamResponse> {
  return apiFetch<TeamResponse>(`/api/admin/teams/${encodeURIComponent(id)}`);
}

export function getAdminMailbox(): Promise<AdminMailboxResponse> {
  return apiFetch<AdminMailboxResponse>("/api/admin/mailboxes");
}

export function getRoutingSettings(): Promise<RoutingSettingsResponse> {
  return apiFetch<RoutingSettingsResponse>("/api/admin/routing");
}

