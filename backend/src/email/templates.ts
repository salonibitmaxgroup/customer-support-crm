/**
 * Reusable HTML and plain-text email templates.
 * Every user-provided value is escaped before it reaches the HTML.
 */

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface TicketEmailInput {
  ticketId: string;
  subject: string;
  status: string;
  priority: string;
  recipientName: string;
  actionUrl: string;
  replyPreview?: string;
  replyAuthorName?: string;
  description?: string;
  previousStatus?: string;
  previousPriority?: string;
  messageTimestamp?: string;
}

const BRAND_NAME = "Support CRM";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const shortReference = (ticketId: string): string => ticketId.slice(-6).toUpperCase();

const layout = (heading: string, bodyHtml: string, actionUrl: string, actionLabel: string): string => `
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(heading)}</title>
    <style>
      body { margin: 0; padding: 0; background: #f5f7fb; font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; }
      .wrap { width: 100%; padding: 24px 12px; }
      .card { max-width: 560px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; }
      .head { padding: 20px 24px; border-bottom: 1px solid #e2e8f0; }
      .brand { font-size: 16px; font-weight: 700; color: #0f172a; }
      .body { padding: 24px; font-size: 15px; line-height: 1.6; }
      .meta { width: 100%; border-collapse: collapse; margin: 16px 0; }
      .meta td { padding: 8px 0; border-bottom: 1px solid #f1f5f9; font-size: 14px; vertical-align: top; }
      .meta td:first-child { color: #64748b; width: 120px; }
      .button { display: inline-block; margin-top: 16px; padding: 10px 18px; background: #2563eb; color: #ffffff !important; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 14px; }
      .foot { padding: 16px 24px; border-top: 1px solid #e2e8f0; color: #64748b; font-size: 12px; }
      .quote { margin: 14px 0 0; padding: 12px 14px; background: #f8fafc; border-left: 3px solid #2563eb; color: #334155; white-space: pre-wrap; }
      @media (max-width: 480px) { .body { padding: 18px; } .head, .foot { padding: 14px 18px; } }
    </style>
  </head>
  <body>
    <div class="wrap">
      <div class="card">
        <div class="head"><span class="brand">${BRAND_NAME}</span></div>
        <div class="body">
          <h2 style="margin: 0 0 8px; font-size: 19px;">${escapeHtml(heading)}</h2>
          ${bodyHtml}
          <a class="button" href="${escapeHtml(actionUrl)}">${escapeHtml(actionLabel)}</a>
        </div>
        <div class="foot">This message was sent by ${BRAND_NAME} on behalf of your support team.</div>
      </div>
    </div>
  </body>
</html>`.trim();

const metaRow = (label: string, value: string): string =>
  `<tr><td>${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`;

const metaTable = (input: TicketEmailInput): string => `
<table class="meta" role="presentation">
  ${metaRow("Reference", "#" + shortReference(input.ticketId))}
  ${metaRow("Ticket ID", input.ticketId)}
  ${metaRow("Subject", input.subject)}
  ${metaRow("Status", input.status)}
  ${metaRow("Priority", input.priority)}
</table>`;

const plainMeta = (input: TicketEmailInput): string =>
  [
    "Reference: #" + shortReference(input.ticketId),
    "Subject: " + input.subject,
    "Status: " + input.status,
    "Priority: " + input.priority,
  ].join("\n");

const wrapText = (heading: string, input: TicketEmailInput, extra: string, actionUrl: string): string =>
  [heading + ",", "", "Hello " + input.recipientName + ",", "", extra, "", plainMeta(input), "", "Open the ticket: " + actionUrl, "", "-- " + BRAND_NAME].join("\n");

export function renderTicketCreatedEmail(input: TicketEmailInput): RenderedEmail {
  const heading = "We received your request";
  const intro = "<p>Your ticket was created and our support team will take a look shortly.</p>";
  const descriptionHtml = input.description
    ? '<p><strong>Description</strong></p><div class="quote">' + escapeHtml(input.description) + "</div>"
    : "";
  const descriptionText = input.description ? "\n\nDescription:\n" + input.description : "";
  return {
    subject: "Ticket created: " + input.subject,
    html: layout(heading, intro + descriptionHtml + metaTable(input), input.actionUrl, "View ticket"),
    text: wrapText(heading, input, "Your ticket was created and our support team will take a look shortly." + descriptionText, input.actionUrl),
  };
}

export function renderTicketAssignedEmail(input: TicketEmailInput): RenderedEmail {
  const heading = "A ticket was assigned to you";
  const intro = "<p>A ticket in your support queue is now assigned to you.</p>";
  return {
    subject: "Ticket assigned: " + input.subject,
    html: layout(heading, intro + metaTable(input), input.actionUrl, "Open ticket"),
    text: wrapText(heading, input, "A ticket in your support queue is now assigned to you.", input.actionUrl),
  };
}

export function renderPublicReplyEmail(input: TicketEmailInput): RenderedEmail {
  const heading = "New reply on your ticket";
  const preview = input.replyPreview ?? "";
  const intro =
    input.replyAuthorName === undefined
      ? "<p>The support team replied to your ticket.</p>"
      : "<p>" + escapeHtml(input.replyAuthorName) + " replied to your ticket.</p>";
  const quoteHtml = preview
    ? '<div class="quote">' + escapeHtml(preview) + "</div>"
    : "";
  const timestampHtml = input.messageTimestamp
    ? "<p>Message time: " + escapeHtml(input.messageTimestamp) + "</p>"
    : "";
  return {
    subject: "[Ticket #" + shortReference(input.ticketId) + "] New Reply - " + input.subject,
    html: layout(heading, intro + quoteHtml + timestampHtml + metaTable(input), input.actionUrl, "Reply in CRM"),
    text: wrapText(
      heading,
      input,
      intro.replace(/<[^>]+>/g, "") +
        (preview ? "\n\nReply:\n" + preview : "") +
        (input.messageTimestamp ? "\n\nMessage time: " + input.messageTimestamp : ""),
      input.actionUrl,
    ),
  };
}

export function renderTicketStatusChangedEmail(input: TicketEmailInput): RenderedEmail {
  const heading = "Your ticket status changed";
  const transition =
    input.previousStatus === undefined
      ? "The status of your ticket is now " + input.status + "."
      : "The status of your ticket changed from " + input.previousStatus + " to " + input.status + ".";
  const intro = "<p>" + escapeHtml(transition) + "</p>";
  return {
    subject: "Ticket update: " + input.subject,
    html: layout(heading, intro + metaTable(input), input.actionUrl, "View ticket"),
    text: wrapText(heading, input, transition, input.actionUrl),
  };
}

export function renderTicketPriorityChangedEmail(input: TicketEmailInput): RenderedEmail {
  const heading = "Your ticket priority changed";
  const transition =
    input.previousPriority === undefined
      ? "The priority of your ticket is now " + input.priority + "."
      : "The priority of your ticket changed from " + input.previousPriority + " to " + input.priority + ".";
  const intro = "<p>" + escapeHtml(transition) + "</p>";
  return {
    subject: "Priority update: " + input.subject,
    html: layout(heading, intro + metaTable(input), input.actionUrl, "View ticket"),
    text: wrapText(heading, input, transition, input.actionUrl),
  };
}

export function renderTestEmail(
  recipientName: string,
  providerName: string,
  actionUrl: string,
): RenderedEmail {
  const heading = "Test email";
  const intro =
    "<p>This is a test message sent from your " + escapeHtml(providerName) + " configuration. The provider accepted it.</p>";
  return {
    subject: "Support CRM test email",
    html: layout(heading, intro, actionUrl, "Open settings"),
    text:
      "Hello " + recipientName + ",\n\nThis is a test message sent from your " + providerName + " configuration. The provider accepted it.\n\nOpen settings: " + actionUrl + "\n\n-- " + BRAND_NAME,
  };
}
