import type { AgentResponse, AgentStatus } from "@crm/contracts";

/**
 * Structural agent input. A full Mongoose document satisfies it, and tests
 * can use plain objects without a database.
 */
export interface SerializableAgent {
  _id: { toString(): string };
  tenantId?: { toString(): string } | null;
  name: string;
  email: string;
  status: AgentStatus;
  createdAt: Date;
  updatedAt: Date;
}

/** Build the public agent response. Never spreads the source document. */
export function toAgentResponse(agent: SerializableAgent): AgentResponse {
  const response: AgentResponse = {
    id: agent._id.toString(),
    name: agent.name,
    email: agent.email,
    status: agent.status,
    createdAt: agent.createdAt.toISOString(),
    updatedAt: agent.updatedAt.toISOString(),
  };
  if (agent.tenantId != null) {
    response.tenantId = agent.tenantId.toString();
  }
  return response;
}
