import {
  COMMENT_VISIBILITY,
  CommentModel,
  EmailConfigurationModel,
  INBOUND_EMAIL_STATUS,
  InboundEmailModel,
  TICKET_CHANNEL,
  TICKET_PRIORITY,
  TICKET_STATUS,
  TicketModel,
  USER_ROLE,
  USER_STATUS,
  UserModel,
} from "@crm/database";
import type { InboundEmailBody } from "../lib/email-validation.js";
import { notifyCustomerMessage, notifyTicketCreated } from "../email/notification.service.js";

/**
 * Inbound email processing.
 *
 * A provider (or an IMAP/Gmail bridge) posts one already-parsed message here.
 * The recipient mailbox decides the tenant; the sender must be an active user
 * of that same tenant. Thread identifiers create a reply, otherwise a customer
 * message opens a ticket. A unique Message-ID record makes retries idempotent.
 */
export interface InboundEmailResult {
  outcome: "ticket_created" | "reply_added" | "duplicate" | "ignored";
  ticketId?: string;
  commentId?: string;
  reason?: string;
}

const TICKET_THREAD_PATTERN = /ticket-([a-f0-9]{24})@crm\.local/i;
const SUBJECT_TICKET_PATTERN = /\[#([a-f0-9]{24})\]/i;
const MAX_COMMENT_LENGTH = 5000;
const MAX_DESCRIPTION_LENGTH = 10000;

const firstMatch = (values: string[], pattern: RegExp): string | undefined => {
  for (const value of values) {
    const match = pattern.exec(value);
    if (match?.[1]) return match[1];
  }
  return undefined;
};

/** Find a ticket id in thread headers, then in a [#id] subject marker. */
export const findThreadTicketId = (input: {
  inReplyTo?: string;
  references?: string[];
  subject?: string;
}): string | undefined => {
  const threadValues = [input.inReplyTo ?? "", ...(input.references ?? [])];
  const fromThread = firstMatch(threadValues, TICKET_THREAD_PATTERN);
  if (fromThread) return fromThread;
  return firstMatch([input.subject ?? ""], SUBJECT_TICKET_PATTERN);
};

const htmlToText = (html: string): string =>
  html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const attachmentSummary = (input: InboundEmailBody): string => {
  const names = (input.attachments ?? []).map((attachment) => attachment.filename);
  return names.length === 0 ? "" : "\n\nAttachments: " + names.join(", ");
};

const messageBody = (input: InboundEmailBody, maxLength: number): string => {
  const raw = input.text?.trim() ? input.text : htmlToText(input.html ?? "");
  const withAttachments = (raw || "(empty message)") + attachmentSummary(input);
  return withAttachments.slice(0, maxLength);
};

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  (error as { code?: unknown }).code === 11000;

const ticketIdFromSubject = (subject: string | undefined): string | undefined =>
  subject === undefined ? undefined : SUBJECT_TICKET_PATTERN.exec(subject)?.[1];

type ConfigFilter = Parameters<typeof EmailConfigurationModel.findOne>[0];

export async function processInboundEmail(input: InboundEmailBody): Promise<InboundEmailResult> {
  // The recipient mailbox is the only source of tenant identity. Never trust
  // a tenant id from the webhook payload.
  const config = await EmailConfigurationModel.findOne({
    $or: [
      { "smtp.fromEmail": { $in: input.to } },
      { "google.email": { $in: input.to } },
    ],
  } as unknown as ConfigFilter);

  if (!config) {
    // Unknown mailbox: do not persist another tenant's message metadata.
    return { outcome: "ignored", reason: "unknown mailbox" };
  }

  const tenantId = config.tenantId;
  const receivedAt = input.receivedAt === undefined ? new Date() : new Date(input.receivedAt);

  let record;
  try {
    record = await InboundEmailModel.create({
      tenantId,
      messageId: input.messageId,
      from: input.from,
      to: input.to,
      ...(input.subject === undefined ? {} : { subject: input.subject }),
      status: INBOUND_EMAIL_STATUS.PROCESSING,
      receivedAt,
    });
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    const existing = await InboundEmailModel.findOne({ tenantId, messageId: input.messageId });
    return {
      outcome: "duplicate",
      ...(existing?.ticketId === undefined ? {} : { ticketId: existing.ticketId.toString() }),
    };
  }

  const markIgnored = async (reason: string): Promise<InboundEmailResult> => {
    await InboundEmailModel.updateOne(
      { _id: record._id },
      { $set: { status: INBOUND_EMAIL_STATUS.IGNORED, reason } },
    );
    return { outcome: "ignored", reason };
  };

  try {
    // A sender must already belong to this tenant and be active.
    const sender = await UserModel.findOne({
      tenantId,
      email: input.from,
      status: USER_STATUS.ACTIVE,
    });
    if (!sender) return await markIgnored("unknown sender");

    const threadTicketId = findThreadTicketId(input);
    type TicketRecord = Parameters<typeof notifyCustomerMessage>[0];
    let ticket: TicketRecord | null = null;
    if (threadTicketId !== undefined) {
      ticket = await TicketModel.findOne({ _id: threadTicketId, tenantId });
      if (!ticket) return await markIgnored("ticket not found in tenant");
    }

    if (ticket) {
      const isOwner =
        sender.role === USER_ROLE.CUSTOMER &&
        ticket.customerId.toString() === sender._id.toString();
      const isStaff =
        sender.role === USER_ROLE.ADMIN || sender.role === USER_ROLE.AGENT;
      if (!isOwner && !isStaff) return await markIgnored("sender cannot access ticket");

      const body = messageBody(input, MAX_COMMENT_LENGTH);
      const comment = (await CommentModel.create({
        tenantId,
        ticketId: ticket._id as never,
        authorId: sender._id,
        body,
        visibility: COMMENT_VISIBILITY.PUBLIC,
      })) as unknown as { _id: { toString(): string } };

      await TicketModel.updateOne(
        { _id: ticket._id, tenantId },
        { $set: { updatedAt: new Date() } },
      );
      await InboundEmailModel.updateOne(
        { _id: record._id },
        {
          $set: {
            status: INBOUND_EMAIL_STATUS.PROCESSED,
            ticketId: ticket._id,
            commentId: comment._id as never,
          },
        },
      );

      // Staff are notified of a customer reply; failures are logged by the
      // notification service and never fail the stored comment.
      void notifyCustomerMessage(ticket, { body, commentId: comment._id.toString() });

      return {
        outcome: "reply_added",
        ticketId: ticket._id.toString(),
        commentId: comment._id.toString(),
      };
    }

    if (sender.role !== USER_ROLE.CUSTOMER) {
      return await markIgnored("only a customer can open a ticket by email");
    }

    const description = messageBody(input, MAX_DESCRIPTION_LENGTH);
    const subject = (input.subject?.trim() || "Email support request").slice(0, 160);
    ticket = await TicketModel.create({
      tenantId,
      subject,
      description,
      status: TICKET_STATUS.OPEN,
      priority: TICKET_PRIORITY.NORMAL,
      channel: TICKET_CHANNEL.EMAIL,
      customerId: sender._id,
    });

    await InboundEmailModel.updateOne(
      { _id: record._id },
      { $set: { status: INBOUND_EMAIL_STATUS.PROCESSED, ticketId: ticket._id } },
    );
    notifyTicketCreated(ticket);

    return { outcome: "ticket_created", ticketId: ticket._id.toString() };
  } catch (error) {
    // Leave no claim behind, so a provider retry can process the message.
    await InboundEmailModel.deleteOne({ _id: record._id }).catch(() => undefined);
    throw error;
  }
}

/** Subject marker used by providers that thread on the subject instead of headers. */
export const ticketSubjectMarker = (ticketId: string): string => `[#${ticketId}]`;

/** Exported for tests that build a thread reference. */
export const ticketThreadRoot = (ticketId: string): string => `<ticket-${ticketId}@crm.local>`;

/** Exported for tests. */
export const subjectTicketId = ticketIdFromSubject;
