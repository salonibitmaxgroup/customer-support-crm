import { z } from "zod";

// Same rule as the User model.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const notificationPreferencesSchema = z
  .object({
    ticketCreated: z.boolean().optional(),
    ticketAssigned: z.boolean().optional(),
    publicReply: z.boolean().optional(),
    statusChanged: z.boolean().optional(),
    priorityChanged: z.boolean().optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, {
    message: "At least one preference is required",
  });

export const testEmailSchema = z
  .object({
    to: z
      .string()
      .trim()
      .toLowerCase()
      .regex(EMAIL_PATTERN, "Recipient email must be a valid email address")
      .optional(),
  })
  .strict();

export const smtpConfigurationSchema = z
  .object({
    host: z.string().trim().min(1, "SMTP host is required").max(255),
    port: z.number().int().min(1).max(65535),
    secure: z.boolean(),
    requireTLS: z.boolean().optional(),
    user: z.string().trim().max(255).optional(),
    // Omit to keep the stored password.
    password: z.string().min(1).max(1024).optional(),
    fromEmail: z
      .string()
      .trim()
      .toLowerCase()
      .regex(EMAIL_PATTERN, "Sender email must be a valid email address"),
    fromName: z.string().trim().max(120).optional(),
  })
  .strict();

export type NotificationPreferencesBody = z.infer<typeof notificationPreferencesSchema>;
export type SmtpConfigurationBody = z.infer<typeof smtpConfigurationSchema>;

/**
 * Payload sent by an inbound email provider after it parsed the MIME message.
 * Attachment content is deliberately not accepted: only safe metadata is
 * stored, so the CRM never becomes an untrusted file dump.
 */
export const inboundEmailSchema = z
  .object({
    messageId: z.string().trim().min(1).max(998),
    from: z.string().trim().toLowerCase().regex(EMAIL_PATTERN, "Sender must be a valid email"),
    to: z
      .array(z.string().trim().toLowerCase().regex(EMAIL_PATTERN, "Recipient must be a valid email"))
      .min(1)
      .max(20),
    subject: z.string().max(500).optional(),
    text: z.string().max(200_000).optional(),
    html: z.string().max(200_000).optional(),
    inReplyTo: z.string().max(998).optional(),
    references: z.array(z.string().max(998)).max(50).optional(),
    attachments: z
      .array(
        z
          .object({
            filename: z.string().trim().min(1).max(255),
            contentType: z.string().max(255).optional(),
            size: z.number().int().nonnegative().max(25_000_000).optional(),
          })
          .strict(),
      )
      .max(20)
      .optional(),
    receivedAt: z.string().datetime().optional(),
  })
  .strict();

export type InboundEmailBody = z.infer<typeof inboundEmailSchema>;

