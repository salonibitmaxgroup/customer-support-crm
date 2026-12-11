import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import type { TicketChannel, TicketPriority } from "./ticket.model.js";

/** How a new unassigned ticket picks its owner. */
export const ROUTING_ASSIGNMENT_MODE = {
  MANUAL: "MANUAL",
  DEFAULT_AGENT: "DEFAULT_AGENT",
  DEFAULT_TEAM: "DEFAULT_TEAM",
} as const;

export type RoutingAssignmentMode =
  (typeof ROUTING_ASSIGNMENT_MODE)[keyof typeof ROUTING_ASSIGNMENT_MODE];

/** What happens when no rule matches. */
export const UNASSIGNED_HANDLING = {
  QUEUE: "QUEUE",
  ASSIGN_DEFAULT: "ASSIGN_DEFAULT",
} as const;

export type UnassignedHandling =
  (typeof UNASSIGNED_HANDLING)[keyof typeof UNASSIGNED_HANDLING];

export interface PriorityRoutingRule {
  priority: TicketPriority;
  agentId?: Types.ObjectId;
  teamId?: Types.ObjectId;
}

export interface ChannelRoutingRule {
  channel: TicketChannel;
  agentId?: Types.ObjectId;
  teamId?: Types.ObjectId;
}

/** One routing configuration per tenant. */
export interface RoutingSettings {
  tenantId: Types.ObjectId;
  defaultAssignment: RoutingAssignmentMode;
  defaultAgentId?: Types.ObjectId;
  defaultTeamId?: Types.ObjectId;
  priorityRules: PriorityRoutingRule[];
  channelRules: ChannelRoutingRule[];
  unassignedHandling: UnassignedHandling;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export type RoutingSettingsDocument = HydratedDocument<RoutingSettings>;

const priorityRuleSchema = new Schema<PriorityRoutingRule>(
  {
    priority: { type: String, required: true, enum: ["LOW", "NORMAL", "HIGH", "URGENT"] },
    agentId: { type: Schema.Types.ObjectId, ref: "User" },
    teamId: { type: Schema.Types.ObjectId, ref: "Team" },
  },
  { _id: false },
);

const channelRuleSchema = new Schema<ChannelRoutingRule>(
  {
    channel: { type: String, required: true, enum: ["WEB", "EMAIL", "CHAT"] },
    agentId: { type: Schema.Types.ObjectId, ref: "User" },
    teamId: { type: Schema.Types.ObjectId, ref: "Team" },
  },
  { _id: false },
);

export const routingSettingsSchema = new Schema<RoutingSettings>(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant", required: true, unique: true },
    defaultAssignment: {
      type: String,
      required: true,
      enum: Object.values(ROUTING_ASSIGNMENT_MODE),
      default: ROUTING_ASSIGNMENT_MODE.MANUAL,
    },
    defaultAgentId: { type: Schema.Types.ObjectId, ref: "User" },
    defaultTeamId: { type: Schema.Types.ObjectId, ref: "Team" },
    priorityRules: { type: [priorityRuleSchema], default: [] },
    channelRules: { type: [channelRuleSchema], default: [] },
    unassignedHandling: {
      type: String,
      required: true,
      enum: Object.values(UNASSIGNED_HANDLING),
      default: UNASSIGNED_HANDLING.QUEUE,
    },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

export const RoutingSettingsModel: Model<RoutingSettings> =
  (mongoose.models.RoutingSettings as Model<RoutingSettings> | undefined) ??
  mongoose.model<RoutingSettings>("RoutingSettings", routingSettingsSchema);
