/** Shared ticket routing contracts. */

import type { TicketChannel, TicketPriority } from "./ticket.js";

export type RoutingAssignmentMode = "MANUAL" | "DEFAULT_AGENT" | "DEFAULT_TEAM";
export type UnassignedHandling = "QUEUE" | "ASSIGN_DEFAULT";

export interface PriorityRoutingRule {
  priority: TicketPriority;
  agentId?: string;
  teamId?: string;
}

export interface ChannelRoutingRule {
  channel: TicketChannel;
  agentId?: string;
  teamId?: string;
}

export interface RoutingSettingsResponse {
  defaultAssignment: RoutingAssignmentMode;
  defaultAgentId?: string;
  defaultTeamId?: string;
  priorityRules: PriorityRoutingRule[];
  channelRules: ChannelRoutingRule[];
  unassignedHandling: UnassignedHandling;
  updatedAt?: string;
}

export interface UpdateRoutingSettingsInput {
  defaultAssignment: RoutingAssignmentMode;
  defaultAgentId?: string;
  defaultTeamId?: string;
  priorityRules: PriorityRoutingRule[];
  channelRules: ChannelRoutingRule[];
  unassignedHandling: UnassignedHandling;
}
