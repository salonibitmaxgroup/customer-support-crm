import type { CustomerResponse, CustomerStatus } from "@crm/contracts";

/**
 * Structural customer input. A full Mongoose document satisfies it, and tests
 * can use plain objects without a database.
 */
export interface SerializableCustomer {
  _id: { toString(): string };
  tenantId?: { toString(): string } | null;
  name: string;
  email: string;
  status: CustomerStatus;
  createdAt: Date;
  updatedAt: Date;
}

/** Build the public customer response. Never spreads the source document. */
export function toCustomerResponse(customer: SerializableCustomer): CustomerResponse {
  const response: CustomerResponse = {
    id: customer._id.toString(),
    name: customer.name,
    email: customer.email,
    status: customer.status,
    createdAt: customer.createdAt.toISOString(),
    updatedAt: customer.updatedAt.toISOString(),
  };
  if (customer.tenantId != null) {
    response.tenantId = customer.tenantId.toString();
  }
  return response;
}
