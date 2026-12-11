import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

/** What an activity record is about. */
export const ACTIVITY_ENTITY_TYPE = {
  TICKET: "TICKET",
  CUSTOMER: "CUSTOMER",
  AGENT: "AGENT",
  TEAM: "TEAM",
  SETTINGS: "SETTINGS",
} as const;

export type ActivityEntityType =
  (typeof ACTIVITY_ENTITY_TYPE)[keyof typeof ACTIVITY_ENTITY_TYPE];

/** Every audited event. Values are stable and stored in MongoDB. */
export const ACTIVITY_ACTION = {
  TICKET_CREATED: "TICKET_CREATED",
  TICKET_ASSIGNED: "TICKET_ASSIGNED",
  TICKET_STATUS_CHANGED: "TICKET_STATUS_CHANGED",
  TICKET_PRIORITY_CHANGED: "TICKET_PRIORITY_CHANGED",
  TICKET_UPDATED: "TICKET_UPDATED",
  TICKET_RESOLVED: "TICKET_RESOLVED",
  TICKET_CLOSED: "TICKET_CLOSED",
  CUSTOMER_CREATED: "CUSTOMER_CREATED",
  CUSTOMER_UPDATED: "CUSTOMER_UPDATED",
  CUSTOMER_DEACTIVATED: "CUSTOMER_DEACTIVATED",
  AGENT_CREATED: "AGENT_CREATED",
  AGENT_UPDATED: "AGENT_UPDATED",
  AGENT_DEACTIVATED: "AGENT_DEACTIVATED",
  USER_CREATED: "USER_CREATED",
  USER_UPDATED: "USER_UPDATED",
  USER_DEACTIVATED: "USER_DEACTIVATED",
  USER_ACTIVATED: "USER_ACTIVATED",
  USER_PASSWORD_RESET: "USER_PASSWORD_RESET",
  TEAM_CREATED: "TEAM_CREATED",
  TEAM_UPDATED: "TEAM_UPDATED",
  TEAM_DEACTIVATED: "TEAM_DEACTIVATED",
  TEAM_MEMBER_ADDED: "TEAM_MEMBER_ADDED",
  TEAM_MEMBER_REMOVED: "TEAM_MEMBER_REMOVED",
  ROUTING_UPDATED: "ROUTING_UPDATED",
  MAILBOX_UPDATED: "MAILBOX_UPDATED",
} as const;

export type ActivityAction = (typeof ACTIVITY_ACTION)[keyof typeof ACTIVITY_ACTION];

/** One previous/new value pair. Never contains secrets. */
export interface ActivityChange {
  field: string;
  from?: string | null;
  to?: string | null;
}

/** Shape of an Activity document stored in MongoDB. */
export interface Activity {
  tenantId: Types.ObjectId;
  ticketId?: Types.ObjectId;
  actorId: Types.ObjectId;
  action: ActivityAction;
  entityType: ActivityEntityType;
  entityId: Types.ObjectId;
  description: string;
  changes?: ActivityChange[];
  createdAt: Date;
  updatedAt: Date;
}

export type ActivityDocument = HydratedDocument<Activity>;

const activityChangeSchema = new Schema<ActivityChange>(
  {
    field: { type: String, required: true },
    from: { type: String, default: null },
    to: { type: String, default: null },
  },
  { _id: false },
);

export const activitySchema = new Schema<Activity>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    ticketId: {
      type: Schema.Types.ObjectId,
      ref: "Ticket",
    },
    actorId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    action: {
      type: String,
      required: true,
      enum: Object.values(ACTIVITY_ACTION),
    },
    entityType: {
      type: String,
      required: true,
      enum: Object.values(ACTIVITY_ENTITY_TYPE),
    },
    entityId: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    changes: {
      type: [activityChangeSchema],
      default: undefined,
    },
  },
  {
    timestamps: true,
  },
);

// Ticket timeline inside one tenant, newest first.
activitySchema.index({ tenantId: 1, ticketId: 1, createdAt: -1 });

// History of one entity (ticket, customer or agent).
activitySchema.index({ tenantId: 1, entityType: 1, entityId: 1, createdAt: -1 });

// Admin activity feed and actor filters.
activitySchema.index({ tenantId: 1, action: 1, actorId: 1, createdAt: -1 });

// Audit records are append-only: reject any mutation through the model.
const rejectMutation = function (): void {
  throw new Error("Activity records are immutable");
};
activitySchema.pre("findOneAndUpdate", rejectMutation);
activitySchema.pre("updateOne", rejectMutation);
activitySchema.pre("findOneAndDelete", rejectMutation);
activitySchema.pre("deleteOne", rejectMutation);
activitySchema.pre("deleteMany", rejectMutation);

// Reuse an existing compiled model during hot reload instead of recompiling it.
export const ActivityModel: Model<Activity> =
  (mongoose.models.Activity as Model<Activity> | undefined) ??
  mongoose.model<Activity>("Activity", activitySchema);

