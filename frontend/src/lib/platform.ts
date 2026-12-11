import type {
  AdministratorListQuery,
  PaginatedAdministratorsResponse,
  PaginatedPlatformAuditLogsResponse,
  PaginatedPlatformUsersResponse,
  PaginatedTenantsResponse,
  PlatformAuditLogListQuery,
  PlatformStatsResponse,
  PlatformTenantDetailResponse,
  PlatformUserDetailResponse,
  PlatformUserListQuery,
  TenantListQuery,
} from "@crm/contracts";
import { apiFetch } from "./api";

/** Append only the defined query values, so the API keeps its defaults. */
function buildQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query.length > 0 ? `?${query}` : "";
}

export function getPlatformStats(): Promise<PlatformStatsResponse> {
  return apiFetch<PlatformStatsResponse>("/api/platform/stats");
}

export function listPlatformTenants(
  query: TenantListQuery = {},
): Promise<PaginatedTenantsResponse> {
  return apiFetch<PaginatedTenantsResponse>(
    `/api/platform/tenants${buildQuery({
      page: query.page,
      limit: query.limit,
      search: query.search,
      status: query.status,
    })}`,
  );
}

export function getPlatformTenant(tenantId: string): Promise<PlatformTenantDetailResponse> {
  return apiFetch<PlatformTenantDetailResponse>(`/api/platform/tenants/${tenantId}`);
}

export function listPlatformAdministrators(
  query: AdministratorListQuery = {},
): Promise<PaginatedAdministratorsResponse> {
  return apiFetch<PaginatedAdministratorsResponse>(
    `/api/platform/administrators${buildQuery({
      page: query.page,
      limit: query.limit,
      search: query.search,
      status: query.status,
      tenantId: query.tenantId,
    })}`,
  );
}

export function listPlatformUsers(
  query: PlatformUserListQuery = {},
): Promise<PaginatedPlatformUsersResponse> {
  return apiFetch<PaginatedPlatformUsersResponse>(
    `/api/platform/users${buildQuery({
      page: query.page,
      limit: query.limit,
      search: query.search,
      role: query.role,
      status: query.status,
      tenantId: query.tenantId,
    })}`,
  );
}

export function getPlatformUser(userId: string): Promise<PlatformUserDetailResponse> {
  return apiFetch<PlatformUserDetailResponse>(`/api/platform/users/${userId}`);
}

export function listPlatformAuditLogs(
  query: PlatformAuditLogListQuery = {},
): Promise<PaginatedPlatformAuditLogsResponse> {
  return apiFetch<PaginatedPlatformAuditLogsResponse>(
    `/api/platform/audit-logs${buildQuery({
      page: query.page,
      limit: query.limit,
      action: query.action,
      tenantId: query.tenantId,
    })}`,
  );
}