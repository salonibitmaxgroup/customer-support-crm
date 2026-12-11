import type { ActivityAction, ActivityResponse } from "@crm/contracts";
import { formatDateTime } from "@/lib/format";
import { ROLE_LABELS, type UserRole } from "@/lib/types";

const ACTION_LABELS: Record<ActivityAction, string> = {
  TICKET_CREATED: "Ticket created",
  TICKET_ASSIGNED: "Ticket assigned",
  TICKET_STATUS_CHANGED: "Status changed",
  TICKET_PRIORITY_CHANGED: "Priority changed",
  TICKET_UPDATED: "Ticket updated",
  TICKET_RESOLVED: "Ticket resolved",
  TICKET_CLOSED: "Ticket closed",
  CUSTOMER_CREATED: "Customer created",
  CUSTOMER_UPDATED: "Customer updated",
  CUSTOMER_DEACTIVATED: "Customer deactivated",
  AGENT_CREATED: "Agent created",
  AGENT_UPDATED: "Agent updated",
  AGENT_DEACTIVATED: "Agent deactivated",
  USER_CREATED: "User created",
  USER_UPDATED: "User updated",
  USER_DEACTIVATED: "User deactivated",
  USER_ACTIVATED: "User activated",
  USER_PASSWORD_RESET: "Password reset",
  TEAM_CREATED: "Team created",
  TEAM_UPDATED: "Team updated",
  TEAM_DEACTIVATED: "Team deactivated",
  TEAM_MEMBER_ADDED: "Team member added",
  TEAM_MEMBER_REMOVED: "Team member removed",
  ROUTING_UPDATED: "Routing updated",
  MAILBOX_UPDATED: "Mailbox updated",
};

const ACTION_TONES: Record<ActivityAction, string> = {
  TICKET_CREATED: "green",
  TICKET_ASSIGNED: "blue",
  TICKET_STATUS_CHANGED: "amber",
  TICKET_PRIORITY_CHANGED: "purple",
  TICKET_UPDATED: "blue",
  TICKET_RESOLVED: "green",
  TICKET_CLOSED: "grey",
  CUSTOMER_CREATED: "green",
  CUSTOMER_UPDATED: "blue",
  CUSTOMER_DEACTIVATED: "red",
  AGENT_CREATED: "green",
  AGENT_UPDATED: "blue",
  AGENT_DEACTIVATED: "red",
  USER_CREATED: "green",
  USER_UPDATED: "blue",
  USER_DEACTIVATED: "red",
  USER_ACTIVATED: "green",
  USER_PASSWORD_RESET: "amber",
  TEAM_CREATED: "green",
  TEAM_UPDATED: "blue",
  TEAM_DEACTIVATED: "red",
  TEAM_MEMBER_ADDED: "blue",
  TEAM_MEMBER_REMOVED: "red",
  ROUTING_UPDATED: "blue",
  MAILBOX_UPDATED: "blue",
};

function roleLabel(role: string): string {
  return ROLE_LABELS[role as UserRole] ?? role;
}

export function ActivityTimeline({ activities }: { activities: ActivityResponse[] }) {
  if (activities.length === 0) {
    return <p className="muted small">No activity yet.</p>;
  }

  return (
    <ol className="timeline">
      {activities.map((activity) => (
        <li className="timeline-item" key={activity.id}>
          <span
            className={`timeline-dot timeline-dot--${ACTION_TONES[activity.action]}`}
            aria-hidden="true"
          />
          <div className="timeline-body">
            <div className="timeline-meta">
              <span className="timeline-action">{ACTION_LABELS[activity.action]}</span>
              {activity.actor ? (
                <span className="badge badge--neutral">
                  {activity.actor.name} - {roleLabel(activity.actor.role)}
                </span>
              ) : null}
              <time className="muted small" dateTime={activity.createdAt}>
                {formatDateTime(activity.createdAt)}
              </time>
            </div>
            <p className="timeline-description">{activity.description}</p>
            {activity.changes && activity.changes.length > 0 ? (
              <ul className="timeline-changes">
                {activity.changes.map((change) => (
                  <li key={change.field}>
                    {change.field}: {change.from ?? "none"} {" -> "} {change.to ?? "none"}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

