import type { UserRole } from "@crm/database";

/** The only user fields the API may return to a client. */
export interface SafeUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  tenantId?: string;
}

/**
 * Structural input. A full Mongoose document satisfies it, and tests can use
 * plain objects without a database.
 */
export interface SerializableUser {
  _id: { toString(): string };
  name: string;
  email: string;
  role: UserRole;
  tenantId?: { toString(): string } | null;
}

/** Build a safe user response. Never spreads the source document. */
export function toSafeUser(user: SerializableUser): SafeUser {
  const safe: SafeUser = {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
  };
  if (user.tenantId != null) {
    safe.tenantId = user.tenantId.toString();
  }
  return safe;
}
