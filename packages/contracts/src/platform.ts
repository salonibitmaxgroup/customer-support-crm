/**
 * Shared Super Admin platform contracts.
 *
 * These describe the platform-level API only. Tenant contracts stay in their
 * own modules, and no type here carries credentials or password hashes.
 */

export type PlatformTenantStatus = "ACTIVE" | "SUSPENDED";
export type PlatformUserRole = "SUPER_ADMIN" | "ADMIN" | "AGENT" | "CUSTOMER";
export type PlatformUserStatus = "ACTIVE" | "SUSPENDED";

export interface PlatformStatsResponse {
  companies: { total: number; active: number; suspended: number };
  users: {
    total: number;
    administrators: number;
    agents: number;
    customers: number;
    superAdmins: number;
  };
  tickets: { total: number; open: number; resolved: number };
}

export interface PlatformTenantSummary {
  id: string;
  name: string;
  slug: string;
  status: PlatformTenantStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformTenantCounts {
  users: number;
  administrators: number;
  agents: number;
  customers: number;
  tickets: number;
}

export interface PlatformTenantDetailResponse {
  tenant: PlatformTenantSummary;
  counts: PlatformTenantCounts;
}

export interface TenantListQuery {
  page?: number;
  limit?: number;
  status?: PlatformTenantStatus;
  search?: string;
}

export interface PaginatedTenantsResponse {
  items: PlatformTenantSummary[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface CreateTenantAdminInput {
  name: string;
  email: string;
  password: string;
}

export interface CreateTenantInput {
  name: string;
  slug: string;
  admin?: CreateTenantAdminInput;
}

export interface UpdateTenantInput {
  name?: string;
  slug?: string;
}

export interface PlatformAdministratorSummary {
  id: string;
  name: string;
  email: string;
  status: PlatformUserStatus;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAdministratorInput {
  tenantId: string;
  name: string;
  email: string;
  password: string;
}

export interface UpdateAdministratorInput {
  status: PlatformUserStatus;
}

export interface AdministratorListQuery {
  page?: number;
  limit?: number;
  tenantId?: string;
  status?: PlatformUserStatus;
  search?: string;
}

export interface PaginatedAdministratorsResponse {
  items: PlatformAdministratorSummary[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PlatformUserSummary {
  id: string;
  name: string;
  email: string;
  role: PlatformUserRole;
  status: PlatformUserStatus;
  tenantId?: string;
  tenantName?: string;
  tenantSlug?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformUserDetailResponse {
  user: PlatformUserSummary;
}

export interface PlatformUserListQuery {
  page?: number;
  limit?: number;
  role?: PlatformUserRole;
  tenantId?: string;
  status?: PlatformUserStatus;
  search?: string;
}

export interface PaginatedPlatformUsersResponse {
  items: PlatformUserSummary[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export type PlatformAuditAction =
  | "COMPANY_CREATED"
  | "COMPANY_UPDATED"
  | "COMPANY_SUSPENDED"
  | "COMPANY_REACTIVATED"
  | "COMPANY_ADMIN_CREATED"
  | "COMPANY_ADMIN_ACTIVATED"
  | "COMPANY_ADMIN_DEACTIVATED"
  | "SUPER_ADMIN_CREATED"
  | "PLATFORM_SETTINGS_CHANGED";

export interface PlatformAuditActor {
  id: string;
  name: string;
  role: PlatformUserRole;
}

export interface PlatformAuditChange {
  field: string;
  from?: string | null;
  to?: string | null;
}

export interface PlatformAuditLogResponse {
  id: string;
  action: PlatformAuditAction;
  description: string;
  actor?: PlatformAuditActor;
  targetType: string;
  targetId: string;
  tenantId?: string;
  tenantName?: string;
  changes?: PlatformAuditChange[];
  createdAt: string;
}

export interface PlatformAuditLogListQuery {
  page?: number;
  limit?: number;
  action?: PlatformAuditAction;
  tenantId?: string;
}

export interface PaginatedPlatformAuditLogsResponse {
  items: PlatformAuditLogResponse[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}