"use client";

import { useActionState } from "react";
import type {
  AgentResponse,
  RoutingSettingsResponse,
  TeamResponse,
} from "@crm/contracts";
import { saveRoutingAction, type AdminActionState } from "@/actions/admin";
import {
  TICKET_CHANNEL_OPTIONS,
  TICKET_PRIORITY_OPTIONS,
} from "@/lib/ticket-options";

const initialState: AdminActionState = {};

function RuleRow({
  prefix,
  label,
  agents,
  teams,
  agentId,
  teamId,
}: {
  prefix: string;
  label: string;
  agents: AgentResponse[];
  teams: TeamResponse[];
  agentId?: string;
  teamId?: string;
}) {
  return (
    <div className="routing-rule">
      <span className="routing-rule-label">{label}</span>
      <div className="routing-rule-fields">
        <label className="routing-rule-field">
          <span className="sr-only">{label} agent</span>
          <select id={`${prefix}AgentId`} name={`${prefix}AgentId`} className="select" defaultValue={agentId ?? ""}>
            <option value="">No agent</option>
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>{agent.name}</option>
            ))}
          </select>
        </label>
        <label className="routing-rule-field">
          <span className="sr-only">{label} team</span>
          <select id={`${prefix}TeamId`} name={`${prefix}TeamId`} className="select" defaultValue={teamId ?? ""}>
            <option value="">No team</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>{team.name}</option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

function ruleCount(count: number): string {
  return `${count} ${count === 1 ? "rule" : "rules"} set`;
}

export function RoutingForm({
  settings,
  agents,
  teams,
}: {
  settings: RoutingSettingsResponse;
  agents: AgentResponse[];
  teams: TeamResponse[];
}) {
  const [state, formAction, pending] = useActionState(saveRoutingAction, initialState);
  const priorityRule = (priority: string) => settings.priorityRules.find((rule) => rule.priority === priority);
  const channelRule = (channel: string) => settings.channelRules.find((rule) => rule.channel === channel);

  return (
    <form className="form routing-form" action={formAction}>
      <div className="routing-sections">
        <section className="routing-card">
          <div className="routing-card-head">
            <div>
              <h2 className="routing-card-title">Default assignment</h2>
              <p className="muted small">How a new ticket is assigned when no channel or priority rule matches.</p>
            </div>
          </div>
          <div className="routing-field-grid">
            <div className="field routing-field--wide">
              <label className="label" htmlFor="defaultAssignment">When a new ticket arrives</label>
              <select id="defaultAssignment" name="defaultAssignment" className="select" defaultValue={settings.defaultAssignment}>
                <option value="MANUAL">Leave unassigned for manual triage</option>
                <option value="DEFAULT_AGENT">Assign to a default agent</option>
                <option value="DEFAULT_TEAM">Assign to the least busy member of a team</option>
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor="defaultAgentId">Default agent</label>
              <select id="defaultAgentId" name="defaultAgentId" className="select" defaultValue={settings.defaultAgentId ?? ""}>
                <option value="">No default agent</option>
                {agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>{agent.name} ({agent.email})</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor="defaultTeamId">Default team</label>
              <select id="defaultTeamId" name="defaultTeamId" className="select" defaultValue={settings.defaultTeamId ?? ""}>
                <option value="">No default team</option>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>{team.name}</option>
                ))}
              </select>
            </div>
          </div>
        </section>

        <details className="routing-card routing-card--expandable">
          <summary className="routing-card-summary">
            <span className="routing-card-title">Mailbox routing</span>
            <span className="muted small">{ruleCount(settings.channelRules.length)}</span>
          </summary>
          <p className="muted small routing-card-help">Channel rules run first. The Email channel represents your connected mailbox. Choose an agent or a team; the agent wins if both are set.</p>
          <div className="routing-rule-list">
            {TICKET_CHANNEL_OPTIONS.map((option) => {
              const rule = channelRule(option.value);
              return (
                <RuleRow
                  key={option.value}
                  prefix={`channel_${option.value}_`}
                  label={option.label}
                  agents={agents}
                  teams={teams}
                  agentId={rule?.agentId}
                  teamId={rule?.teamId}
                />
              );
            })}
          </div>
        </details>

        <details className="routing-card routing-card--expandable">
          <summary className="routing-card-summary">
            <span className="routing-card-title">Priority-based routing</span>
            <span className="muted small">{ruleCount(settings.priorityRules.length)}</span>
          </summary>
          <p className="muted small routing-card-help">Priority rules run after channel rules and before the default assignment.</p>
          <div className="routing-rule-list">
            {TICKET_PRIORITY_OPTIONS.map((option) => {
              const rule = priorityRule(option.value);
              return (
                <RuleRow
                  key={option.value}
                  prefix={`priority_${option.value}_`}
                  label={option.label}
                  agents={agents}
                  teams={teams}
                  agentId={rule?.agentId}
                  teamId={rule?.teamId}
                />
              );
            })}
          </div>
        </details>

        <section className="routing-card">
          <div className="routing-card-head">
            <div>
              <h2 className="routing-card-title">Unassigned tickets</h2>
              <p className="muted small">What happens when no agent or team is chosen.</p>
            </div>
          </div>
          <div className="routing-field-grid">
            <div className="field routing-field--wide">
              <label className="label" htmlFor="unassignedHandling">Unassigned tickets</label>
              <select id="unassignedHandling" name="unassignedHandling" className="select" defaultValue={settings.unassignedHandling}>
                <option value="QUEUE">Keep in the unassigned queue</option>
                <option value="ASSIGN_DEFAULT">Apply the default assignment</option>
              </select>
            </div>
          </div>
        </section>
      </div>

      {state.error ? <p className="form-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="form-success" role="status">{state.success}</p> : null}

      <div className="form-actions routing-actions">
        <button className="btn btn--primary" type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save routing settings"}
        </button>
        <span className="muted small">Changes apply to newly received tickets.</span>
      </div>
    </form>
  );
}
