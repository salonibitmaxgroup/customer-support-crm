import type { TenantUserContext } from "@crm/auth";
import type {
  PaginatedTeamsResponse,
  TeamMemberSummary,
  TeamResponse,
} from "@crm/contracts";
import {
  ACTIVITY_ACTION,
  ACTIVITY_ENTITY_TYPE,
  TICKET_STATUS,
  TeamModel,
  TicketModel,
  USER_ROLE,
  USER_STATUS,
  UserModel,
  toObjectId,
} from "@crm/database";
import { HttpError } from "../lib/http-error.js";
import { toTeamResponse } from "../lib/serialize-admin.js";
import type {
  CreateTeamBody,
  TeamListQueryInput,
  UpdateTeamBody,
} from "../lib/admin-validation.js";
import { recordActivity } from "./activity.service.js";

type TeamFilter = Parameters<typeof TeamModel.findOne>[0];
type UserFilter = Parameters<typeof UserModel.findOne>[0];

const asTeamFilter = (filter: Record<string, unknown>): TeamFilter =>
  filter as unknown as TeamFilter;
const asUserFilter = (filter: Record<string, unknown>): UserFilter =>
  filter as unknown as UserFilter;

const forbidden = (message: string): HttpError => new HttpError(403, "FORBIDDEN", message);
const notFound = (): HttpError => new HttpError(404, "NOT_FOUND", "Team not found");

/** Tickets that still occupy an agent. */
const ACTIVE_TICKET_STATUSES = [
  TICKET_STATUS.OPEN,
  TICKET_STATUS.IN_PROGRESS,
  TICKET_STATUS.WAITING_FOR_CUSTOMER,
];

const requireAdmin = (actor: TenantUserContext): void => {
  if (actor.role !== USER_ROLE.ADMIN) throw forbidden("Only an admin can manage teams");
};

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const uniqueIds = (ids: string[]): string[] => [...new Set(ids)];

/** Open-ticket count per agent, one aggregation for the whole page. */
async function workloadByAgent(
  tenantId: string,
  agentIds: string[],
): Promise<Map<string, number>> {
  if (agentIds.length === 0) return new Map();
  const rows = await TicketModel.aggregate<{ _id: { toString(): string }; count: number }>([
    {
      $match: {
        tenantId: toObjectId(tenantId),
        assignedAgentId: { $in: agentIds.map(toObjectId) },
        status: { $in: ACTIVE_TICKET_STATUSES },
      },
    },
    { $group: { _id: "$assignedAgentId", count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [row._id.toString(), row.count]));
}

async function requireAgents(tenantId: string, ids: string[]): Promise<void> {
  const wanted = uniqueIds(ids);
  if (wanted.length === 0) return;
  const agents = await UserModel.find(
    asUserFilter({
      _id: { $in: wanted },
      tenantId,
      role: USER_ROLE.AGENT,
      status: USER_STATUS.ACTIVE,
    }),
  ).select("_id");
  if (agents.length !== wanted.length) {
    throw new HttpError(
      400,
      "INVALID_MEMBER",
      "Every team member must be an active agent of your company",
    );
  }
}

async function findTeam(actor: TenantUserContext, teamId: string) {
  const team = await TeamModel.findOne(
    asTeamFilter({ _id: teamId, tenantId: actor.tenantId }),
  );
  if (!team) throw notFound();
  return team;
}

export async function listTeams(
  actor: TenantUserContext,
  query: TeamListQueryInput,
): Promise<PaginatedTeamsResponse> {
  requireAdmin(actor);

  const filter: Record<string, unknown> = { tenantId: actor.tenantId };
  if (query.status) filter.status = query.status;
  if (query.search) filter.name = new RegExp(escapeRegex(query.search), "i");

  const { page, limit } = query;
  const [teams, total] = await Promise.all([
    TeamModel.find(asTeamFilter(filter))
      .sort({ name: 1 })
      .skip((page - 1) * limit)
      .limit(limit),
    TeamModel.countDocuments(asTeamFilter(filter)),
  ]);

  const allMemberIds = uniqueIds(teams.flatMap((team) => team.memberIds.map(String)));
  const workload = await workloadByAgent(actor.tenantId, allMemberIds);

  return {
    items: teams.map((team) => {
      const openTickets = team.memberIds.reduce(
        (sum, id) => sum + (workload.get(id.toString()) ?? 0),
        0,
      );
      return toTeamResponse(team, { openTickets });
    }),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

export async function getTeam(
  actor: TenantUserContext,
  teamId: string,
): Promise<TeamResponse> {
  requireAdmin(actor);
  const team = await findTeam(actor, teamId);

  const members = await UserModel.find(
    asUserFilter({ _id: { $in: team.memberIds }, tenantId: actor.tenantId }),
  ).select("name email status");
  const workload = await workloadByAgent(
    actor.tenantId,
    members.map((member) => member._id.toString()),
  );

  const memberSummaries: TeamMemberSummary[] = members.map((member) => ({
    id: member._id.toString(),
    name: member.name,
    email: member.email,
    status: member.status,
    openTickets: workload.get(member._id.toString()) ?? 0,
  }));
  const openTickets = memberSummaries.reduce((sum, member) => sum + member.openTickets, 0);

  return toTeamResponse(team, {
    memberCount: memberSummaries.length,
    openTickets,
    members: memberSummaries,
  });
}

export async function createTeam(
  actor: TenantUserContext,
  input: CreateTeamBody,
): Promise<TeamResponse> {
  requireAdmin(actor);
  const memberIds = uniqueIds(input.memberIds ?? []);
  await requireAgents(actor.tenantId, memberIds);

  const existing = await TeamModel.findOne(
    asTeamFilter({ tenantId: actor.tenantId, name: input.name }),
  );
  if (existing) {
    throw new HttpError(409, "TEAM_EXISTS", "A team with this name already exists");
  }

  const team = await TeamModel.create({
    tenantId: actor.tenantId,
    name: input.name,
    description: input.description,
    memberIds,
  });

  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.TEAM,
    entityId: team._id,
    action: ACTIVITY_ACTION.TEAM_CREATED,
    description: `Team ${team.name} created`,
  });

  return getTeam(actor, team._id.toString());
}

export async function updateTeam(
  actor: TenantUserContext,
  teamId: string,
  input: UpdateTeamBody,
): Promise<TeamResponse> {
  requireAdmin(actor);
  const team = await findTeam(actor, teamId);

  if (input.name !== undefined && input.name !== team.name) {
    const duplicate = await TeamModel.findOne(
      asTeamFilter({ tenantId: actor.tenantId, name: input.name, _id: { $ne: team._id } }),
    );
    if (duplicate) {
      throw new HttpError(409, "TEAM_EXISTS", "A team with this name already exists");
    }
  }

  Object.assign(team, input);
  await team.save();

  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.TEAM,
    entityId: team._id,
    action:
      input.status === "INACTIVE"
        ? ACTIVITY_ACTION.TEAM_DEACTIVATED
        : ACTIVITY_ACTION.TEAM_UPDATED,
    description: `Team ${team.name} updated`,
    changes: Object.entries(input).map(([field, to]) => ({
      field,
      from: null,
      to: String(to),
    })),
  });

  return getTeam(actor, teamId);
}

export async function addTeamMember(
  actor: TenantUserContext,
  teamId: string,
  agentId: string,
): Promise<TeamResponse> {
  requireAdmin(actor);
  const team = await findTeam(actor, teamId);
  await requireAgents(actor.tenantId, [agentId]);

  if (team.memberIds.some((id) => id.toString() === agentId)) {
    throw new HttpError(409, "MEMBER_EXISTS", "This agent is already on the team");
  }

  team.memberIds.push(toObjectId(agentId));
  await team.save();

  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.TEAM,
    entityId: team._id,
    action: ACTIVITY_ACTION.TEAM_MEMBER_ADDED,
    description: "Agent added to team",
    changes: [{ field: "member", from: null, to: agentId }],
  });

  return getTeam(actor, teamId);
}

export async function removeTeamMember(
  actor: TenantUserContext,
  teamId: string,
  agentId: string,
): Promise<TeamResponse> {
  requireAdmin(actor);
  const team = await findTeam(actor, teamId);

  if (!team.memberIds.some((id) => id.toString() === agentId)) {
    throw new HttpError(404, "NOT_FOUND", "This agent is not on the team");
  }

  team.memberIds = team.memberIds.filter((id) => id.toString() !== agentId);
  await team.save();

  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.TEAM,
    entityId: team._id,
    action: ACTIVITY_ACTION.TEAM_MEMBER_REMOVED,
    description: "Agent removed from team",
    changes: [{ field: "member", from: agentId, to: null }],
  });

  return getTeam(actor, teamId);
}

