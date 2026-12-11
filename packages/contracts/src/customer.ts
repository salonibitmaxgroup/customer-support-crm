/**
 * Shared Customer contracts.
 *
 * Customers are Users with the CUSTOMER role, so this module only describes
 * the public API shape. It stays independent of databases and frameworks.
 */

export type CustomerStatus = "ACTIVE" | "SUSPENDED";

export interface CreateCustomerInput {
  name: string;
  email: string;
  password: string;
}

export interface UpdateCustomerInput {
  name?: string;
  email?: string;
  status?: CustomerStatus;
}

export interface CustomerResponse {
  id: string;
  tenantId?: string;
  name: string;
  email: string;
  status: CustomerStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerListQuery {
  page?: number;
  limit?: number;
  status?: CustomerStatus;
  search?: string;
}

export interface PaginatedCustomersResponse {
  items: CustomerResponse[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
