import { randomUUID } from "node:crypto";
import {
  EmailConfigurationModel,
  USER_ROLE,
  USER_STATUS,
  UserModel,
  type EmailNotificationPreferences,
} from "@crm/database";
import { getEmailDeliveryHandler, enqueueEmailDelivery } from "./delivery.service.js";
import {
  renderPublicReplyEmail,
  renderTicketAssignedEmail,
  renderTicketCreatedEmail,
  renderTicketPriorityChangedEmail,
  renderTicketStatusChangedEmail,
  type RenderedEmail,
} from "./templates.js";

/**
 * Notification generation: decides who should receive which email.
 * Provider-specific delivery lives behind the delivery handler.
 */

interface TicketForEmail {
  _id: { toString(): string };
  tenantId: { toString(): string };
  subject: string;
  status: string;
  priority: string;
  customerId: { toString(): string };
  assignedAgentId?: { toString(): string } | null;
  updatedAt?: Date;
}

type PreferenceKey = keyof EmailNotificationPreferences;

type ConfigFilter = Parameters<typeof EmailConfigurationModel.findOne>[0];
type UserFilter = Parameters<typeof UserModel.findOne>[0];

const asConfigFilter = (filter: Record<string, unknown>): ConfigFilter =>
  filter as unknown as ConfigFilter;
const asUserFilter = (filter: Record<string, unknown>): UserFilter =>
  filter as unknown as UserFilter;

const webUrl = (): string => process.env.WEB_URL ?? "http://localhost:3000";

/** Stable thread root per ticket, plus a unique id for each outbound message. */
const emailThread = (ticketId: string): {
  messageId: string;
  inReplyTo: string;
  references: string[];
} => {
  const root = "<ticket-" + ticketId + "@crm.local>";
  return {
    messageId: "<" + randomUUID() + "." + ticketId + "@crm.local>",
    inReplyTo: root,
    references: [root],
  };
};

const logFailure = (error: unknown): void => {
  // Never log addresses, content or credentials.
  const name = error instanceof Error ? error.name : "UnknownError";
  console.error("[email] notification could not be generated: " + name);
};

const emailInput = (
  ticket: TicketForEmail,
  recipientName: string,
  extra: { replyPreview?: string; replyAuthorName?: string } = {},
) => ({
  ticketId: ticket._id.toString(),
  subject: ticket.subject,
  status: ticket.status,
  priority: ticket.priority,
  recipientName,
  actionUrl: webUrl() + "/tickets/" + ticket._id.toString(),
  ...(extra.replyPreview === undefined ? {} : { replyPreview: extra.replyPreview }),
  ...(extra.replyAuthorName === undefined
    ? {}
    : { replyAuthorName: extra.replyAuthorName }),
});

async function notifyRecipient(
  ticket: TicketForEmail,
  recipientId: string | undefined,
  preference: PreferenceKey,
  template: string,
  render: (recipientName: string) => RenderedEmail,
  dedupeKey?: string,
): Promise<void> {
  // No delivery infrastructure configured (unit tests or email disabled).
  if (getEmailDeliveryHandler() === null) return;
  if (recipientId === undefined) return;

  try {
    const tenantId = ticket.tenantId.toString();

    const config = await EmailConfigurationModel.findOne(asConfigFilter({ tenantId }));
    if (!config || !config.notifications[preference]) return;

    // Only active users of the same tenant receive email.
    const recipient = await UserModel.findOne(
      asUserFilter({ _id: recipientId, tenantId, status: USER_STATUS.ACTIVE }),
    ).select("name email");
    if (!recipient || typeof recipient.email !== "string" || recipient.email.length === 0) {
      return;
    }

    const email = render(recipient.name);
    await enqueueEmailDelivery({
      tenantId,
      template,
      message: {
        to: recipient.email,
        subject: email.subject,
        html: email.html,
        text: email.text,
        ...emailThread(ticket._id.toString()),
      },
      requestedAt: new Date().toISOString(),
      ...(dedupeKey === undefined ? {} : { dedupeKey }),
    });
  } catch (error) {
    logFailure(error);
  }
}

export function notifyTicketCreated(ticket: TicketForEmail): void {
  void notifyRecipient(
    ticket,
    ticket.customerId.toString(),
    "ticketCreated",
    "ticket-created",
    (name) => renderTicketCreatedEmail(emailInput(ticket, name)),
    "ticket-created:" + ticket._id.toString() + ":" + ticket.customerId.toString(),
  );
}

export function notifyTicketAssigned(ticket: TicketForEmail): void {
  void notifyRecipient(
    ticket,
    ticket.assignedAgentId?.toString(),
    "ticketAssigned",
    "ticket-assigned",
    (name) => renderTicketAssignedEmail(emailInput(ticket, name)),
    "ticket-assigned:" +
      ticket._id.toString() +
      ":" +
      (ticket.assignedAgentId?.toString() ?? "none"),
  );
}

/** Only staff replies email the customer; internal notes never reach this. */
export function notifyPublicReply(
  ticket: TicketForEmail,
  reply: {
    body: string;
    authorRole: "CUSTOMER" | "STAFF";
    visibility?: "PUBLIC" | "INTERNAL";
    authorName?: string;
    commentId?: string;
  },
): void {
  // Internal notes are staff-only and must never email a customer.
  if (reply.visibility !== undefined && reply.visibility !== "PUBLIC") return;
  if (reply.authorRole !== "STAFF") return;
  void notifyRecipient(
    ticket,
    ticket.customerId.toString(),
    "publicReply",
    "public-reply",
    (name) =>
      renderPublicReplyEmail(
        emailInput(ticket, name, {
          replyPreview: reply.body,
          ...(reply.authorName === undefined
            ? {}
            : { replyAuthorName: reply.authorName }),
        }),
      ),
    reply.commentId === undefined
      ? undefined
      : reply.commentId + ":" + ticket.customerId.toString(),
  );
}

/**
 * A customer sent a public chat message: email the support team.
 * The assigned agent is notified when present, otherwise every active
 * admin and agent of the tenant. The customer never emails themselves.
 */
export async function notifyCustomerMessage(
  ticket: TicketForEmail,
  message: { body: string; commentId: string },
): Promise<void> {
  if (getEmailDeliveryHandler() === null) return;

  try {
    const tenantId = ticket.tenantId.toString();

    const config = await EmailConfigurationModel.findOne(asConfigFilter({ tenantId }));
    if (!config || !config.notifications.publicReply) return;

    const filter: Record<string, unknown> = {
      tenantId,
      status: USER_STATUS.ACTIVE,
      role: { $in: [USER_ROLE.ADMIN, USER_ROLE.AGENT] },
    };
    if (ticket.assignedAgentId) filter._id = ticket.assignedAgentId.toString();

    const recipients = await UserModel.find(asUserFilter(filter)).select("name email");

    for (const recipient of recipients) {
      if (typeof recipient.email !== "string" || recipient.email.length === 0) continue;
      const email = renderPublicReplyEmail(
        emailInput(ticket, recipient.name, { replyPreview: message.body }),
      );
      await enqueueEmailDelivery({
        tenantId,
        template: "public-reply",
        message: {
          to: recipient.email,
          subject: email.subject,
          html: email.html,
          text: email.text,
          ...emailThread(ticket._id.toString()),
        },
        requestedAt: new Date().toISOString(),
        // One email per comment and recipient, even on a repeated run.
        dedupeKey: message.commentId + ":" + recipient._id.toString(),
      });
    }
  } catch (error) {
    logFailure(error);
  }
}

export function notifyTicketStatusChanged(ticket: TicketForEmail): void {
  void notifyRecipient(
    ticket,
    ticket.customerId.toString(),
    "statusChanged",
    "ticket-status-changed",
    (name) => renderTicketStatusChangedEmail(emailInput(ticket, name)),
    "ticket-status:" +
      ticket._id.toString() +
      ":" +
      ticket.status +
      ":" +
      (ticket.updatedAt?.toISOString() ?? ""),
  );
}

export function notifyTicketPriorityChanged(ticket: TicketForEmail): void {
  void notifyRecipient(
    ticket,
    ticket.customerId.toString(),
    "priorityChanged",
    "ticket-priority-changed",
    (name) => renderTicketPriorityChangedEmail(emailInput(ticket, name)),
    "ticket-priority:" +
      ticket._id.toString() +
      ":" +
      ticket.priority +
      ":" +
      (ticket.updatedAt?.toISOString() ?? ""),
  );
}

