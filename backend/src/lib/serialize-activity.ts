import type {
  ActivityActorSummary,
  ActivityChange,
  ActivityEntityType,
  ActivityAction,
  ActivityResponse,
} from "@crm/contracts";

/**
 * Structural activity input. A full Mongoose document satisfies it, and tests
 * can use plain objects without a database.
 */
export interface SerializableActivity {
  _id: { toString(): string };
  entityType: ActivityEntityType;
  entityId: { toString(): string };
  ticketId?: { toString(): string } | null;
  action: ActivityAction;
  description: string;
  changes?: Array<{ field: string; from?: string | null; to?: string | null }> | null;
  createdAt: Date;
}

const toChange = (change: {
  field: string;
  from?: string | null;
  to?: string | null;
}): ActivityChange => ({
  field: change.field,
  from: change.from ?? null,
  to: change.to ?? null,
});

/** Build the public activity response. Never spreads the source document. */
export function toActivityResponse(
  activity: SerializableActivity,
  actor?: ActivityActorSummary,
): ActivityResponse {
  return {
    id: activity._id.toString(),
    entityType: activity.entityType,
    entityId: activity.entityId.toString(),
    ...(activity.ticketId == null ? {} : { ticketId: activity.ticketId.toString() }),
    action: activity.action,
    description: activity.description,
    ...(activity.changes === undefined || activity.changes === null || activity.changes.length === 0
      ? {}
      : { changes: activity.changes.map(toChange) }),
    ...(actor === undefined ? {} : { actor }),
    createdAt: activity.createdAt.toISOString(),
  };
}
