import type { TicketChannel, TicketPriority, TicketStatus } from "@crm/contracts";

export interface TicketOption<T extends string> {
  value: T;
  label: string;
}

export type BadgeTone = "neutral" | "blue" | "amber" | "purple" | "green" | "red" | "grey";

export const TICKET_STATUS_OPTIONS: TicketOption<TicketStatus>[] = [
  { value: "OPEN", label: "Open" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "WAITING_FOR_CUSTOMER", label: "Waiting for customer" },
  { value: "RESOLVED", label: "Resolved" },
  { value: "CLOSED", label: "Closed" },
];

export const TICKET_PRIORITY_OPTIONS: TicketOption<TicketPriority>[] = [
  { value: "LOW", label: "Low" },
  { value: "NORMAL", label: "Normal" },
  { value: "HIGH", label: "High" },
  { value: "URGENT", label: "Urgent" },
];

export const TICKET_CHANNEL_OPTIONS: TicketOption<TicketChannel>[] = [
  { value: "WEB", label: "Web" },
  { value: "EMAIL", label: "Email" },
  { value: "CHAT", label: "Chat" },
];

const STATUS_VALUES = TICKET_STATUS_OPTIONS.map((option) => option.value);
const PRIORITY_VALUES = TICKET_PRIORITY_OPTIONS.map((option) => option.value);
const CHANNEL_VALUES = TICKET_CHANNEL_OPTIONS.map((option) => option.value);

export function isTicketStatus(value: string): value is TicketStatus {
  return (STATUS_VALUES as string[]).includes(value);
}

export function isTicketPriority(value: string): value is TicketPriority {
  return (PRIORITY_VALUES as string[]).includes(value);
}

export function isTicketChannel(value: string): value is TicketChannel {
  return (CHANNEL_VALUES as string[]).includes(value);
}

export function ticketStatusLabel(status: TicketStatus): string {
  return TICKET_STATUS_OPTIONS.find((option) => option.value === status)?.label ?? status;
}

export function ticketPriorityLabel(priority: TicketPriority): string {
  return TICKET_PRIORITY_OPTIONS.find((option) => option.value === priority)?.label ?? priority;
}

export function ticketChannelLabel(channel: TicketChannel): string {
  return TICKET_CHANNEL_OPTIONS.find((option) => option.value === channel)?.label ?? channel;
}

export function statusTone(status: TicketStatus): BadgeTone {
  switch (status) {
    case "OPEN":
      return "blue";
    case "IN_PROGRESS":
      return "amber";
    case "WAITING_FOR_CUSTOMER":
      return "purple";
    case "RESOLVED":
      return "green";
    case "CLOSED":
      return "grey";
  }
}

export function priorityTone(priority: TicketPriority): BadgeTone {
  switch (priority) {
    case "LOW":
      return "neutral";
    case "NORMAL":
      return "blue";
    case "HIGH":
      return "amber";
    case "URGENT":
      return "red";
  }
}
