/** Shared Admin dashboard contracts. */

import type { EmailConfigurationStatus } from "./email.js";

export type AdminManageableRole = "ADMIN" | "AGENT" | "CUSTOMER";

export interface AdminUserResponse {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  role: AdminManageableRole;
  status: "ACTIVE" | "SUSPENDED";
  createdAt: string;
  updatedAt: string;
}

export interface AdminUserListQuery {
  page?: number;
  limit?: number;
  role?: AdminManageableRole;
  status?: "ACTIVE" | "SUSPENDED";
  search?: string;
}

export interface PaginatedAdminUsersResponse {
  items: AdminUserResponse[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface CreateAdminUserInput {
  name: string;
  email: string;
  password: string;
  role: AdminManageableRole;
}

export interface UpdateAdminUserInput {
  name?: string;
  email?: string;
  role?: AdminManageableRole;
  status?: "ACTIVE" | "SUSPENDED";
}

export interface ResetUserPasswordInput {
  password: string;
}

export interface RolePermissionOverview {
  role: AdminManageableRole;
  label: string;
  description: string;
  capabilities: string[];
}

export interface RolePermissionOverviewResponse {
  items: RolePermissionOverview[];
  customRolesSupported: boolean;
}

export interface DistributionItem {
  key: string;
  label: string;
  count: number;
}

export interface TimeSeriesPoint {
  date: string;
  count: number;
}

export interface AgentWorkloadItem {
  agentId: string;
  name: string;
  openTickets: number;
  inProgressTickets: number;
  totalTickets: number;
}

export interface RecentActivityItem {
  id: string;
  action: string;
  description: string;
  actorName?: string;
  ticketId?: string;
  createdAt: string;
}

export interface AdminOverviewCounts {
  totalTickets: number;
  open: number;
  inProgress: number;
  waitingForCustomer: number;
  resolved: number;
  closed: number;
  totalAgents: number;
  activeAgents: number;
}

export interface AdminOverviewResponse {
  counts: AdminOverviewCounts;
  statusDistribution: DistributionItem[];
  priorityDistribution: DistributionItem[];
  volumeTrend: TimeSeriesPoint[];
  agentWorkload: AgentWorkloadItem[];
  recentActivity: RecentActivityItem[];
  range: { from: string; to: string; groupBy: "day" | "week" | "month" };
}

export interface AdminReportResponse {
  range: { from: string; to: string };
  totalTickets: number;
  resolvedTickets: number;
  openTickets: number;
  closedTickets: number;
  /** Null when no ticket in range has both createdAt and resolvedAt. */
  averageResolutionHours: number | null;
  volumeByDay: TimeSeriesPoint[];
  byPriority: DistributionItem[];
  byChannel: DistributionItem[];
  agentWorkload: AgentWorkloadItem[];
  assignedCount: number;
  unassignedCount: number;
}

export interface AdminMailboxResponse {
  enabled: boolean;
  config: EmailConfigurationStatus;
}
