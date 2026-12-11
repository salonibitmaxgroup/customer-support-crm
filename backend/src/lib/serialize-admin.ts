import type {
  AdminManageableRole,
  AdminUserResponse,
  RoutingSettingsResponse,
  TeamMemberSummary,
  TeamResponse,
} from "@crm/contracts";
import type {
  RoutingAssignmentMode,
  TeamStatus,
  UnassignedHandling,
  UserStatus,
} from "@crm/database";
interface Ref {
  toString(): string;
}

export interface SerializableAdminUser {
  _id: Ref;
  tenantId: Ref;
  name: string;
  email: string;
  role: AdminManageableRole;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

/** Public admin user fields. Password hashes never reach this builder. */
export function toAdminUserResponse(user: SerializableAdminUser): AdminUserResponse {
  return {
    id: user._id.toString(),
    tenantId: user.tenantId.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export interface SerializableTeam {
  _id: Ref;
  tenantId: Ref;
  name: string;
  description?: string;
  status: TeamStatus;
  memberIds: Ref[];
  createdAt: Date;
  updatedAt: Date;
}

export function toTeamResponse(
  team: SerializableTeam,
  options: {
    memberCount?: number;
    openTickets?: number;
    members?: TeamMemberSummary[];
  } = {},
): TeamResponse {
  const response: TeamResponse = {
    id: team._id.toString(),
    tenantId: team.tenantId.toString(),
    name: team.name,
    status: team.status,
    memberCount: options.memberCount ?? team.memberIds.length,
    openTickets: options.openTickets ?? 0,
    createdAt: team.createdAt.toISOString(),
    updatedAt: team.updatedAt.toISOString(),
  };
  if (team.description !== undefined) response.description = team.description;
  if (options.members !== undefined) response.members = options.members;
  return response;
}

export interface SerializableRouting {
  defaultAssignment: RoutingAssignmentMode;
  defaultAgentId?: Ref | null;
  defaultTeamId?: Ref | null;
  priorityRules: Array<{ priority: string; agentId?: Ref | null; teamId?: Ref | null }>;
  channelRules: Array<{ channel: string; agentId?: Ref | null; teamId?: Ref | null }>;
  unassignedHandling: UnassignedHandling;
  updatedAt: Date;
}

export function toRoutingResponse(routing: SerializableRouting): RoutingSettingsResponse {
  const response: RoutingSettingsResponse = {
    defaultAssignment: routing.defaultAssignment,
    priorityRules: routing.priorityRules.map((rule) => ({
      priority: rule.priority as RoutingSettingsResponse["priorityRules"][number]["priority"],
      ...(rule.agentId == null ? {} : { agentId: rule.agentId.toString() }),
      ...(rule.teamId == null ? {} : { teamId: rule.teamId.toString() }),
    })),
    channelRules: routing.channelRules.map((rule) => ({
      channel: rule.channel as RoutingSettingsResponse["channelRules"][number]["channel"],
      ...(rule.agentId == null ? {} : { agentId: rule.agentId.toString() }),
      ...(rule.teamId == null ? {} : { teamId: rule.teamId.toString() }),
    })),
    unassignedHandling: routing.unassignedHandling,
    updatedAt: routing.updatedAt.toISOString(),
  };
  if (routing.defaultAgentId != null) response.defaultAgentId = routing.defaultAgentId.toString();
  if (routing.defaultTeamId != null) response.defaultTeamId = routing.defaultTeamId.toString();
  return response;
}


