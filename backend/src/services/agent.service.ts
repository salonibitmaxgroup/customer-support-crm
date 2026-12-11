import { hashPassword, type TenantUserContext } from "@crm/auth";
import type { AgentResponse, PaginatedAgentsResponse } from "@crm/contracts";
import { ACTIVITY_ACTION, ACTIVITY_ENTITY_TYPE, USER_ROLE, USER_STATUS, UserModel } from "@crm/database";
import { HttpError } from "../lib/http-error.js";
import { toAgentResponse } from "../lib/serialize-agent.js";
import type {
  AgentListQueryInput,
  CreateAgentBody,
  UpdateAgentBody,
} from "../lib/agent-validation.js";
import { recordActivity } from "./activity.service.js";
import { disconnectUser, publishDirectoryChanged } from "../realtime/publisher.js";

/**
 * Mongoose casts string ids in queries, but its filter types expect ObjectId.
 * The cast is limited to query filters built only from validated input and
 * the authenticated context.
 */
type UserFilter = Parameters<typeof UserModel.findOne>[0];

const asUserFilter = (filter: Record<string, unknown>): UserFilter =>
  filter as unknown as UserFilter;

const notFound = (): HttpError => new HttpError(404, "NOT_FOUND", "Agent not found");
const forbidden = (): HttpError =>
  new HttpError(403, "FORBIDDEN", "Only an admin can manage agents");
const emailInUse = (): HttpError =>
  new HttpError(409, "EMAIL_IN_USE", "This email is already in use in this company");

/** Only a tenant ADMIN may manage agents. */
function requireAgentAdmin(actor: TenantUserContext): void {
  if (actor.role !== USER_ROLE.ADMIN) throw forbidden();
}

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  (error as { code?: unknown }).code === 11000;

/** Escape user text before it is used inside a regular expression. */
const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function createAgent(
  actor: TenantUserContext,
  input: CreateAgentBody,
): Promise<AgentResponse> {
  requireAgentAdmin(actor);

  // Friendly duplicate check. The unique tenant index is the final guard.
  const existing = await UserModel.findOne(
    asUserFilter({ tenantId: actor.tenantId, email: input.email }),
  );
  if (existing) throw emailInUse();

  const passwordHash = await hashPassword(input.password);

  try {
    const agent = await UserModel.create({
      name: input.name,
      email: input.email,
      passwordHash,
      // The server assigns the role and the tenant. The client cannot.
      role: USER_ROLE.AGENT,
      status: USER_STATUS.ACTIVE,
      tenantId: actor.tenantId,
    });

    await recordActivity({
      actor,
      entityType: ACTIVITY_ENTITY_TYPE.AGENT,
      entityId: agent._id,
      action: ACTIVITY_ACTION.AGENT_CREATED,
      description: "Agent created",
    });
    publishDirectoryChanged(actor.tenantId, "agent", "created", agent._id.toString());

    return toAgentResponse(agent);
  } catch (error) {
    if (isDuplicateKeyError(error)) throw emailInUse();
    throw error;
  }
}

export async function listAgents(
  actor: TenantUserContext,
  query: AgentListQueryInput,
): Promise<PaginatedAgentsResponse> {
  requireAgentAdmin(actor);

  // Every query starts with the authenticated tenant and the agent role.
  const filter: Record<string, unknown> = {
    tenantId: actor.tenantId,
    role: USER_ROLE.AGENT,
  };

  if (query.status) filter.status = query.status;
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ name: pattern }, { email: pattern }];
  }

  const { page, limit } = query;
  const [agents, total] = await Promise.all([
    UserModel.find(asUserFilter(filter))
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    UserModel.countDocuments(asUserFilter(filter)),
  ]);

  return {
    items: agents.map((agent) => toAgentResponse(agent)),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

export async function getAgent(
  actor: TenantUserContext,
  agentId: string,
): Promise<AgentResponse> {
  requireAgentAdmin(actor);

  const agent = await UserModel.findOne(
    asUserFilter({ _id: agentId, tenantId: actor.tenantId, role: USER_ROLE.AGENT }),
  );
  // Same response for missing and other-tenant agents.
  if (!agent) throw notFound();
  return toAgentResponse(agent);
}

export async function updateAgent(
  actor: TenantUserContext,
  agentId: string,
  input: UpdateAgentBody,
): Promise<AgentResponse> {
  requireAgentAdmin(actor);

  // Load the current values to compare and to keep the update tenant-scoped.
  const current = await UserModel.findOne(
    asUserFilter({ _id: agentId, tenantId: actor.tenantId, role: USER_ROLE.AGENT }),
  );
  if (!current) throw notFound();

  if (input.email !== undefined && input.email !== current.email) {
    const existing = await UserModel.findOne(
      asUserFilter({
        tenantId: actor.tenantId,
        email: input.email,
        _id: { $ne: agentId },
      }),
    );
    if (existing) throw emailInUse();
  }

  try {
    const agent = await UserModel.findOneAndUpdate(
      asUserFilter({ _id: agentId, tenantId: actor.tenantId, role: USER_ROLE.AGENT }),
      { $set: input },
      { new: true, runValidators: true },
    );
    if (!agent) throw notFound();

    // Only real changes are audited.
    const changes = (["name", "email", "status"] as const)
      .filter((field) => input[field] !== undefined && input[field] !== current[field])
      .map((field) => ({
        field,
        from: String(current[field] ?? ""),
        to: String(input[field] ?? ""),
      }));
    if (changes.length > 0) {
      await recordActivity({
        actor,
        entityType: ACTIVITY_ENTITY_TYPE.AGENT,
        entityId: agent._id,
        action: ACTIVITY_ACTION.AGENT_UPDATED,
        description: "Agent updated",
        changes,
      });
      const action =
        input.status === USER_STATUS.SUSPENDED
          ? "deactivated"
          : input.status === USER_STATUS.ACTIVE
            ? "activated"
            : "updated";
      publishDirectoryChanged(actor.tenantId, "agent", action, agent._id.toString());
    }
    if (input.status === USER_STATUS.SUSPENDED) disconnectUser(agent._id.toString());

    return toAgentResponse(agent);
  } catch (error) {
    if (isDuplicateKeyError(error)) throw emailInUse();
    throw error;
  }
}

/** Soft delete: keep the record and the history, deactivate the login. */
export async function deactivateAgent(
  actor: TenantUserContext,
  agentId: string,
): Promise<AgentResponse> {
  requireAgentAdmin(actor);

  const current = await UserModel.findOne(
    asUserFilter({ _id: agentId, tenantId: actor.tenantId, role: USER_ROLE.AGENT }),
  );
  if (!current) throw notFound();

  // Already suspended: nothing to change and nothing to audit.
  if (current.status === USER_STATUS.SUSPENDED) return toAgentResponse(current);

  const agent = await UserModel.findOneAndUpdate(
    asUserFilter({ _id: agentId, tenantId: actor.tenantId, role: USER_ROLE.AGENT }),
    { $set: { status: USER_STATUS.SUSPENDED } },
    { new: true, runValidators: true },
  );
  if (!agent) throw notFound();

  await recordActivity({
    actor,
    entityType: ACTIVITY_ENTITY_TYPE.AGENT,
    entityId: agent._id,
    action: ACTIVITY_ACTION.AGENT_DEACTIVATED,
    description: "Agent deactivated",
    changes: [{ field: "status", from: current.status, to: USER_STATUS.SUSPENDED }],
  });

  // A deactivated account must not keep an authorized realtime connection.
  disconnectUser(agent._id.toString());
  publishDirectoryChanged(actor.tenantId, "agent", "deactivated", agent._id.toString());

  return toAgentResponse(agent);
}



