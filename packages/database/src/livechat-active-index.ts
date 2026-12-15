import mongoose from "mongoose";

/**
 * Deployment guard for the one-active-live-chat-per-customer invariant.
 *
 * The unique partial index is declared on the model, but MongoDB only enforces
 * it when it actually exists. These helpers let the API verify it at startup
 * and let the migration script plan an idempotent backfill without deleting
 * history.
 */

export const LIVE_CHAT_ACTIVE_INDEX_NAME = "livechat_active_conversation_unique";
export const LIVE_CHAT_COLLECTION_NAME = "livechatconversations";

export interface ActiveKeyDocument {
  _id: { toString(): string };
  tenantId: { toString(): string };
  customerId: { toString(): string };
  status: string;
  assignedAgentId?: { toString(): string } | null;
  /** Legacy rows may be missing it, so sorting must never assume a Date. */
  lastMessageAt?: Date | string | null;
  activeKey?: string | null;
}

export interface ActiveKeyBackfillPlan {
  /** Customer/tenant pairs with at least one WAITING or ASSIGNED chat. */
  groups: number;
  /** The one conversation kept active per group. */
  canonical: string[];
  /** Extra active conversations to end in place (never deleted). */
  duplicates: string[];
  /** Canonical conversations that still need activeKey = "ACTIVE". */
  needsActiveKey: string[];
  /** ENDED conversations that still carry activeKey = "ACTIVE". */
  staleEnded: string[];
}

const activityTime = (value: ActiveKeyDocument["lastMessageAt"]): number => {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
};

/**
 * Decide which active conversation wins for each customer and tenant.
 * The database is never touched here, so the plan is easy to test.
 *
 * Canonical choice: an ASSIGNED chat first (an agent is already talking),
 * then the most recent activity, then the highest id for determinism.
 */
export function planActiveKeyBackfill(
  documents: ActiveKeyDocument[],
): ActiveKeyBackfillPlan {
  const groups = new Map<string, ActiveKeyDocument[]>();
  const staleEnded: string[] = [];

  for (const document of documents) {
    if (document.status === "ENDED") {
      // An ended chat must not keep the unique-index guard value.
      if (document.activeKey === "ACTIVE") staleEnded.push(document._id.toString());
      continue;
    }
    if (document.status !== "WAITING" && document.status !== "ASSIGNED") continue;
    const key = `${document.tenantId.toString()}:${document.customerId.toString()}`;
    const list = groups.get(key) ?? [];
    list.push(document);
    groups.set(key, list);
  }

  const plan: ActiveKeyBackfillPlan = {
    groups: groups.size,
    canonical: [],
    duplicates: [],
    needsActiveKey: [],
    staleEnded,
  };

  for (const list of groups.values()) {
    list.sort((left, right) => {
      const leftAssigned = left.status === "ASSIGNED" ? 1 : 0;
      const rightAssigned = right.status === "ASSIGNED" ? 1 : 0;
      if (leftAssigned !== rightAssigned) return rightAssigned - leftAssigned;
      const byTime = activityTime(right.lastMessageAt) - activityTime(left.lastMessageAt);
      if (byTime !== 0) return byTime;
      return right._id.toString().localeCompare(left._id.toString());
    });

    const [canonical, ...rest] = list;
    plan.canonical.push(canonical._id.toString());
    if (canonical.activeKey !== "ACTIVE") {
      plan.needsActiveKey.push(canonical._id.toString());
    }
    plan.duplicates.push(...rest.map((document) => document._id.toString()));
  }

  return plan;
}

export interface IndexSpecLike {
  name?: string;
  key?: Record<string, unknown>;
  unique?: boolean;
  partialFilterExpression?: Record<string, unknown>;
}

export interface ActiveIndexCheck {
  ok: boolean;
  error?: string;
}

const MIGRATION_HINT =
  "Run `pnpm --filter @crm/database migrate:livechat-active-index -- --apply` " +
  "after backing up the livechatconversations collection.";

/** Validate the index specification returned by MongoDB's listIndexes. */
export function validateActiveIndex(indexes: IndexSpecLike[]): ActiveIndexCheck {
  const index = indexes.find((item) => item.name === LIVE_CHAT_ACTIVE_INDEX_NAME);
  if (!index) {
    return {
      ok: false,
      error: `Missing unique index "${LIVE_CHAT_ACTIVE_INDEX_NAME}". ${MIGRATION_HINT}`,
    };
  }

  const key = index.key ?? {};
  if (key.tenantId !== 1 || key.customerId !== 1 || key.activeKey !== 1) {
    return {
      ok: false,
      error: `Index "${LIVE_CHAT_ACTIVE_INDEX_NAME}" has the wrong key. Expected { tenantId: 1, customerId: 1, activeKey: 1 }. ${MIGRATION_HINT}`,
    };
  }
  if (index.unique !== true) {
    return {
      ok: false,
      error: `Index "${LIVE_CHAT_ACTIVE_INDEX_NAME}" is not unique. Drop and recreate it with the migration.`,
    };
  }
  if (index.partialFilterExpression?.activeKey !== "ACTIVE") {
    return {
      ok: false,
      error: `Index "${LIVE_CHAT_ACTIVE_INDEX_NAME}" is not partial on { activeKey: "ACTIVE" }. Drop and recreate it with the migration.`,
    };
  }

  return { ok: true };
}

/** Read the live index list and validate it. Safe to call once at startup. */
export async function verifyActiveIndex(): Promise<ActiveIndexCheck> {
  const db = mongoose.connection.db;
  if (!db) return { ok: false, error: "MongoDB is not connected" };

  try {
    const indexes = await db.collection(LIVE_CHAT_COLLECTION_NAME).indexes();
    return validateActiveIndex(indexes);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    return {
      ok: false,
      error: `Could not read live-chat indexes: ${message}. ${MIGRATION_HINT}`,
    };
  }
}
