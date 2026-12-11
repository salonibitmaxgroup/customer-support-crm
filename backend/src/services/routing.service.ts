import type { TenantUserContext } from "@crm/auth";
import type { RoutingSettingsResponse } from "@crm/contracts";
import {
  ROUTING_ASSIGNMENT_MODE,
  RoutingSettingsModel,
  TICKET_STATUS,
  TeamModel,
  isDatabaseConnected,
  TicketModel,
  USER_ROLE,
  USER_STATUS,
  UserModel,
  toObjectId,
} from "@crm/database";
import { HttpError } from "../lib/http-error.js";
import { toRoutingResponse } from "../lib/serialize-admin.js";

type RoutingFilter = Parameters<typeof RoutingSettingsModel.findOne>[0];
type TeamFilter = Parameters<typeof TeamModel.findOne>[0];
type UserFilter = Parameters<typeof UserModel.findOne>[0];

const asRoutingFilter = (filter: Record<string, unknown>): RoutingFilter =>
  filter as unknown as RoutingFilter;
const asTeamFilter = (filter: Record<string, unknown>): TeamFilter =>
  filter as unknown as TeamFilter;
const asUserFilter = (filter: Record<string, unknown>): UserFilter =>
  filter as unknown as UserFilter;

const forbidden = (message: string): HttpError => new HttpError(403, "FORBIDDEN", message);

const ACTIVE_TICKET_STATUSES = [
  TICKET_STATUS.OPEN,
  TICKET_STATUS.IN_PROGRESS,
  TICKET_STATUS.WAITING_FOR_CUSTOMER,
];

const requireAdmin = (actor: TenantUserContext): void => {
  if (actor.role !== USER_ROLE.ADMIN) {
    throw forbidden("Only an admin can manage routing settings");
  }
};

export interface RoutingTarget {
  agentId?: string;
  teamId?: string;
}

export interface RoutingAssignment {
  agentId: string;
  agentName: string;
  source: "CHANNEL" | "PRIORITY" | "DEFAULT" | "UNASSIGNED";
}

export async function getRoutingSettings(
  actor: TenantUserContext,
): Promise<RoutingSettingsResponse> {
  requireAdmin(actor);
  const settings = await RoutingSettingsModel.findOne(
    asRoutingFilter({ tenantId: actor.tenantId }),
  );
  if (!settings) {
    return {
      defaultAssignment: ROUTING_ASSIGNMENT_MODE.MANUAL,
      priorityRules: [],
      channelRules: [],
      unassignedHandling: "QUEUE",
    };
  }
  return toRoutingResponse(settings);
}

/** Validate every agent and team in a routing payload against this tenant. */
export async function assertRoutingTargets(
  actor: TenantUserContext,
  targets: Array<{ agentId?: string; teamId?: string }>,
): Promise<void> {
  const agentIds = [...new Set(targets.flatMap((t) => (t.agentId ? [t.agentId] : [])))];
  const teamIds = [...new Set(targets.flatMap((t) => (t.teamId ? [t.teamId] : [])))];

  if (agentIds.length > 0) {
    const agents = await UserModel.find(
      asUserFilter({
        _id: { $in: agentIds },
        tenantId: actor.tenantId,
        role: USER_ROLE.AGENT,
        status: USER_STATUS.ACTIVE,
      }),
    ).select("_id");
    if (agents.length !== agentIds.length) {
      throw new HttpError(
        400,
        "INVALID_AGENT",
        "Routing can only use active agents of your company",
      );
    }
  }

  if (teamIds.length > 0) {
    const teams = await TeamModel.find(
      asTeamFilter({
        _id: { $in: teamIds },
        tenantId: actor.tenantId,
        status: "ACTIVE",
      }),
    ).select("_id");
    if (teams.length !== teamIds.length) {
      throw new HttpError(
        400,
        "INVALID_TEAM",
        "Routing can only use active teams of your company",
      );
    }
  }
}

/** Pick the active agent in a team with the fewest active tickets. */
async function pickTeamAgent(
  tenantId: string,
  teamId: string,
): Promise<{ agentId: string; agentName: string } | null> {
  const team = await TeamModel.findOne(
    asTeamFilter({ _id: teamId, tenantId, status: "ACTIVE" }),
  );
  if (!team) return null;

  const members = await UserModel.find(
    asUserFilter({
      _id: { $in: team.memberIds },
      tenantId,
      role: USER_ROLE.AGENT,
      status: USER_STATUS.ACTIVE,
    }),
  ).select("name");
  if (members.length === 0) return null;

  const rows = await TicketModel.aggregate<{ _id: { toString(): string }; count: number }>([
    {
      $match: {
        tenantId: toObjectId(tenantId),
        assignedAgentId: { $in: members.map((member) => member._id) },
        status: { $in: ACTIVE_TICKET_STATUSES },
      },
    },
    { $group: { _id: "$assignedAgentId", count: { $sum: 1 } } },
  ]);
  const workload = new Map(rows.map((row) => [row._id.toString(), row.count]));

  let best = members[0];
  for (const member of members) {
    if ((workload.get(member._id.toString()) ?? 0) < (workload.get(best._id.toString()) ?? 0)) {
      best = member;
    }
  }
  return { agentId: best._id.toString(), agentName: best.name };
}

async function resolveTarget(
  tenantId: string,
  target: RoutingTarget,
): Promise<{ agentId: string; agentName: string } | null> {
  if (target.agentId) {
    const agent = await UserModel.findOne(
      asUserFilter({
        _id: target.agentId,
        tenantId,
        role: USER_ROLE.AGENT,
        status: USER_STATUS.ACTIVE,
      }),
    ).select("name");
    return agent ? { agentId: agent._id.toString(), agentName: agent.name } : null;
  }
  if (target.teamId) return pickTeamAgent(tenantId, target.teamId);
  return null;
}

/**
 * Apply routing to a newly created ticket. Only call this for ticket creation;
 * an explicit reassignment is a separate admin action.
 */
export async function applyRoutingToNewTicket(
  tenantId: string,
  ticket: { channel: string; priority: string; assignedAgentId?: unknown },
): Promise<RoutingAssignment | null> {
  if (ticket.assignedAgentId != null) return null;
  // Unit tests run without a database connection; routing must never block
  // ticket creation, so skip it in that case.
  if (!isDatabaseConnected()) return null;

  const settings = await RoutingSettingsModel.findOne(asRoutingFilter({ tenantId }));
  if (!settings) return null;

  const channelRule = settings.channelRules.find((rule) => rule.channel === ticket.channel);
  const priorityRule = settings.priorityRules.find((rule) => rule.priority === ticket.priority);

  let target: RoutingTarget | undefined;
  let source: RoutingAssignment["source"] | undefined;

  if (channelRule) {
    target = { agentId: channelRule.agentId?.toString(), teamId: channelRule.teamId?.toString() };
    source = "CHANNEL";
  } else if (priorityRule) {
    target = { agentId: priorityRule.agentId?.toString(), teamId: priorityRule.teamId?.toString() };
    source = "PRIORITY";
  } else if (
    settings.defaultAssignment === ROUTING_ASSIGNMENT_MODE.DEFAULT_AGENT &&
    settings.defaultAgentId
  ) {
    target = { agentId: settings.defaultAgentId.toString() };
    source = "DEFAULT";
  } else if (
    settings.defaultAssignment === ROUTING_ASSIGNMENT_MODE.DEFAULT_TEAM &&
    settings.defaultTeamId
  ) {
    target = { teamId: settings.defaultTeamId.toString() };
    source = "DEFAULT";
  } else if (settings.unassignedHandling === "ASSIGN_DEFAULT") {
    target = {
      agentId: settings.defaultAgentId?.toString(),
      teamId: settings.defaultTeamId?.toString(),
    };
    source = "UNASSIGNED";
  }

  if (!target || !source) return null;
  const resolved = await resolveTarget(tenantId, target);
  return resolved ? { ...resolved, source } : null;
}

