import type {
  PlatformAdministratorSummary,
  PlatformAuditActor,
  PlatformAuditLogResponse,
  PlatformTenantSummary,
  PlatformUserRole,
  PlatformUserStatus,
  PlatformUserSummary,
} from "@crm/contracts";
import type { PlatformAuditAction, PlatformAuditChange } from "@crm/database";
import { normalizeObjectId } from "./object-id.js";

/** Structural tenant input. A Mongoose document satisfies it too. */
export interface SerializableTenant {
  _id: { toString(): string };
  name: string;
  slug: string;
  status: "ACTIVE" | "SUSPENDED";
  createdAt: Date;
  updatedAt: Date;
}

export interface SerializableTenantRef {
  _id: { toString(): string };
  name: string;
  slug: string;
}

/** Structural user input without credentials. */
export interface SerializablePlatformUser {
  _id: { toString(): string; getTimestamp?: () => Date };
  name: string;
  email: string;
  role: PlatformUserRole;
  status: PlatformUserStatus;
  tenantId?: { toString(): string } | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface SerializablePlatformAudit {
  _id: { toString(): string };
  action: PlatformAuditAction;
  description: string;
  targetType: string;
  targetId: { toString(): string };
  tenantId?: { toString(): string } | null;
  changes?: PlatformAuditChange[];
  createdAt: Date;
}

/** Return an ISO timestamp for a Date or a date-like value. */
function isoDate(value: unknown): string | undefined {
  if (value == null) return undefined;
  const date = value instanceof Date ? value : new Date(value as string | number);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** ObjectId embeds its creation time, which covers legacy rows without timestamps. */
function objectIdTimestamp(id: { getTimestamp?: () => Date }): string | undefined {
  if (typeof id.getTimestamp !== "function") return undefined;
  return isoDate(id.getTimestamp());
}

/** Build a user's public timestamps without trusting legacy rows to have them. */
function userTimestamps(user: SerializablePlatformUser): {
  createdAt: string;
  updatedAt: string;
} {
  const createdAt =
    isoDate(user.createdAt) ??
    isoDate(user.updatedAt) ??
    objectIdTimestamp(user._id) ??
    "";
  return {
    createdAt,
    updatedAt: isoDate(user.updatedAt) ?? createdAt,
  };
}

/** Build the public company response. Never spreads the source document. */
export function toTenantSummary(tenant: SerializableTenant): PlatformTenantSummary {
  return {
    id: tenant._id.toString(),
    name: tenant.name,
    slug: tenant.slug,
    status: tenant.status,
    createdAt: tenant.createdAt.toISOString(),
    updatedAt: tenant.updatedAt.toISOString(),
  };
}

/** Build the public platform user response. */
export function toPlatformUserSummary(
  user: SerializablePlatformUser,
  tenant?: SerializableTenantRef,
): PlatformUserSummary {
  const { createdAt, updatedAt } = userTimestamps(user);
  const response: PlatformUserSummary = {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    createdAt,
    updatedAt,
  };
  const tenantId = normalizeObjectId(user.tenantId);
  if (tenantId) {
    response.tenantId = tenantId;
    response.tenantName = tenant?.name ?? "Unknown company";
    response.tenantSlug = tenant?.slug ?? "";
  }
  return response;
}

/** Build the company administrator response used by the platform console. */
export function toAdministratorSummary(
  user: SerializablePlatformUser,
  tenant?: SerializableTenantRef,
): PlatformAdministratorSummary {
  const { createdAt, updatedAt } = userTimestamps(user);
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    status: user.status,
    tenantId: normalizeObjectId(user.tenantId) ?? "",
    tenantName: tenant?.name ?? "Unknown company",
    tenantSlug: tenant?.slug ?? "",
    createdAt,
    updatedAt,
  };
}

export interface SerializableAuditActor {
  _id: { toString(): string };
  name: string;
  role: PlatformUserRole;
}

/** Build the public audit response. */
export function toPlatformAuditLog(
  audit: SerializablePlatformAudit,
  actor?: SerializableAuditActor,
  tenant?: SerializableTenantRef,
): PlatformAuditLogResponse {
  const actorSummary: PlatformAuditActor | undefined = actor
    ? { id: actor._id.toString(), name: actor.name, role: actor.role }
    : undefined;

  const response: PlatformAuditLogResponse = {
    id: audit._id.toString(),
    action: audit.action,
    description: audit.description,
    targetType: audit.targetType,
    targetId: audit.targetId.toString(),
    createdAt: audit.createdAt.toISOString(),
  };
  if (actorSummary) response.actor = actorSummary;
  if (audit.tenantId != null) {
    response.tenantId = audit.tenantId.toString();
    response.tenantName = tenant?.name;
  }
  if (audit.changes && audit.changes.length > 0) {
    response.changes = audit.changes.map((change) => ({
      field: change.field,
      from: change.from,
      to: change.to,
    }));
  }
  return response;
}