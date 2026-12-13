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
import { missingSmtpEnvironment } from "./email-environment.js";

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
  description?: string;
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

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** True when a user record has a usable, well-formed recipient address. */
export const isNotifiableEmail = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 254 && EMAIL_PATTERN.test(value);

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

/**
 * Tenant mailbox settings, or server SMTP defaults when no mailbox row exists.
 * A missing row must not block notifications when the server SMTP is complete.
 */
const notificationSettings = (
  config: { enabled?: boolean; notifications: EmailNotificationPreferences } | null,
  preference: PreferenceKey,
): { enabled: boolean; preferenceEnabled: boolean } => {
  if (config) {
    return {
      enabled: config.enabled !== false,
      preferenceEnabled: config.notifications[preference] === true,
    };
  }
  const serverSmtpReady = missingSmtpEnvironment().length === 0;
  return { enabled: serverSmtpReady, preferenceEnabled: serverSmtpReady };
};
const logFailure = (error: unknown): void => {
  // Never log addresses, content or credentials. A queue outage has a safe,
  // public message that helps an operator understand why email stopped.
  const name = error instanceof Error ? error.name : "UnknownError";
  const safeMessage =
    error instanceof Error && error.name === "EmailServiceUnavailableError"
      ? ": " + error.message
      : "";
  console.error("[email] notification could not be generated: " + name + safeMessage);
};

/** Safe diagnostics, enabled with EMAIL_DEBUG=true. Never logs addresses or content. */
const debugEmail = (ticket: TicketForEmail, message: string): void => {
  if (process.env.EMAIL_DEBUG !== "true") return;
  console.info("[email] " + message + " ticket=" + ticket._id.toString());
};

/** Stable ticket marker in the subject, so replies thread without headers. */
export const withTicketMarker = (subject: string, ticketId: string): string => {
  const marker = "[#" + ticketId + "]";
  return subject.includes(marker) ? subject : (subject + " " + marker).trim();
};

const emailInput = (
  ticket: TicketForEmail,
  recipientName: string,
  extra: {
    replyPreview?: string;
    replyAuthorName?: string;
    messageTimestamp?: string;
  } = {},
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
  ...(extra.messageTimestamp === undefined
    ? {}
    : { messageTimestamp: extra.messageTimestamp }),
  ...(ticket.description === undefined ? {} : { description: ticket.description }),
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
  if (getEmailDeliveryHandler() === null) {
    debugEmail(ticket, "skipped: no delivery handler");
    return;
  }
  if (recipientId === undefined) {
    debugEmail(ticket, "skipped: no recipient");
    return;
  }

  try {
    const tenantId = ticket.tenantId.toString();

    const config = await EmailConfigurationModel.findOne(asConfigFilter({ tenantId }));
    // A paused mailbox sends nothing, even when individual preferences are on.
    const settings = notificationSettings(config, preference);
    if (!settings.enabled) {
      debugEmail(ticket, config ? "skipped: mailbox disabled" : "skipped: no mailbox and server SMTP incomplete");
      return;
    }
    if (!settings.preferenceEnabled) {
      debugEmail(ticket, "skipped: notification preference disabled");
      return;
    }

    // Only active users of the same tenant receive email.
    const recipient = await UserModel.findOne(
      asUserFilter({ _id: recipientId, tenantId, status: USER_STATUS.ACTIVE }),
    ).select("name email");
    if (!recipient || !isNotifiableEmail(recipient.email)) {
      debugEmail(ticket, "skipped: recipient inactive or without email");
      return;
    }

    const email = render(recipient.name);
    await enqueueEmailDelivery({
      tenantId,
      template,
      message: {
        to: recipient.email,
        subject: withTicketMarker(email.subject, ticket._id.toString()),
        html: email.html,
        text: email.text,
        ...emailThread(ticket._id.toString()),
      },
      requestedAt: new Date().toISOString(),
      ...(dedupeKey === undefined ? {} : { dedupeKey }),
    });
    debugEmail(ticket, "queued " + template);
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
    const settings = notificationSettings(config, "publicReply");
    if (!settings.enabled || !settings.preferenceEnabled) return;

    const filter: Record<string, unknown> = {
      tenantId,
      status: USER_STATUS.ACTIVE,
      role: { $in: [USER_ROLE.ADMIN, USER_ROLE.AGENT] },
    };
    if (ticket.assignedAgentId) filter._id = ticket.assignedAgentId.toString();

    const recipients = await UserModel.find(asUserFilter(filter)).select("name email");

    for (const recipient of recipients) {
      if (!isNotifiableEmail(recipient.email)) continue;
      const email = renderPublicReplyEmail(
        emailInput(ticket, recipient.name, { replyPreview: message.body }),
      );
      await enqueueEmailDelivery({
        tenantId,
        template: "public-reply",
        message: {
          to: recipient.email,
          subject: withTicketMarker(email.subject, ticket._id.toString()),
          html: email.html,
          text: email.text,
          ...emailThread(ticket._id.toString()),
        },
        requestedAt: new Date().toISOString(),
        // One email per comment and recipient, even on a repeated run.
        dedupeKey: message.commentId + ":" + recipient._id.toString(),
      });
      debugEmail(ticket, "queued public-reply to staff");
    }
  } catch (error) {
    logFailure(error);
  }
}

export function notifyTicketStatusChanged(
  ticket: TicketForEmail,
  previousStatus?: string,
): void {
  void notifyRecipient(
    ticket,
    ticket.customerId.toString(),
    "statusChanged",
    "ticket-status-changed",
    (name) => renderTicketStatusChangedEmail({
      ...emailInput(ticket, name),
      ...(previousStatus === undefined ? {} : { previousStatus }),
    }),
    "ticket-status:" +
      ticket._id.toString() +
      ":" +
      ticket.status +
      ":" +
      (ticket.updatedAt?.toISOString() ?? ""),
  );
}

export function notifyTicketPriorityChanged(
  ticket: TicketForEmail,
  previousPriority?: string,
): void {
  void notifyRecipient(
    ticket,
    ticket.customerId.toString(),
    "priorityChanged",
    "ticket-priority-changed",
    (name) => renderTicketPriorityChangedEmail({
      ...emailInput(ticket, name),
      ...(previousPriority === undefined ? {} : { previousPriority }),
    }),
    "ticket-priority:" +
      ticket._id.toString() +
      ":" +
      ticket.priority +
      ":" +
      (ticket.updatedAt?.toISOString() ?? ""),
  );
}

