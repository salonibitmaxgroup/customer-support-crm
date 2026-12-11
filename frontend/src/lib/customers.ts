import type {
  CustomerListQuery,
  CustomerResponse,
  PaginatedCustomersResponse,
} from "@crm/contracts";
import { apiFetch } from "./api";

/** Turn a typed customer query into the API query string. */
export function buildCustomerQuery(query: CustomerListQuery): string {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.status) params.set("status", query.status);
  if (query.search) params.set("search", query.search);
  const queryString = params.toString();
  return queryString.length > 0 ? `?${queryString}` : "";
}

export async function listCustomers(
  query: CustomerListQuery = {},
): Promise<PaginatedCustomersResponse> {
  return apiFetch<PaginatedCustomersResponse>(`/api/customers${buildCustomerQuery(query)}`);
}

export async function getCustomer(id: string): Promise<CustomerResponse> {
  return apiFetch<CustomerResponse>(`/api/customers/${encodeURIComponent(id)}`);
}
