import type { TicketPriority, TicketStatus } from "@crm/contracts";
import {
  priorityTone,
  statusTone,
  ticketPriorityLabel,
  ticketStatusLabel,
} from "@/lib/ticket-options";

export function StatusBadge({ status }: { status: TicketStatus }) {
  return <span className={`badge badge--${statusTone(status)}`}>{ticketStatusLabel(status)}</span>;
}

export function PriorityBadge({ priority }: { priority: TicketPriority }) {
  return (
    <span className={`badge badge--${priorityTone(priority)}`}>
      {ticketPriorityLabel(priority)}
    </span>
  );
}

/** Active or suspended customer/agent account. */
export function UserStatusBadge({ status }: { status: "ACTIVE" | "SUSPENDED" }) {
  return (
    <span className={`badge badge--${status === "ACTIVE" ? "green" : "grey"}`}>
      {status === "ACTIVE" ? "Active" : "Suspended"}
    </span>
  );
}
