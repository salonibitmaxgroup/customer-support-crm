import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

/** Email provider a tenant can use. */
export const EMAIL_PROVIDER = {
  SMTP: "SMTP",
  GOOGLE: "GOOGLE",
} as const;

export type EmailProviderName = (typeof EMAIL_PROVIDER)[keyof typeof EMAIL_PROVIDER];

/** Which events may send email. Internal notes are never an option. */
export interface EmailNotificationPreferences {
  ticketCreated: boolean;
  ticketAssigned: boolean;
  publicReply: boolean;
  statusChanged: boolean;
  priorityChanged: boolean;
}

export interface SmtpConfiguration {
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  user?: string;
  /** AES-256-GCM ciphertext. Never the plain password. */
  passwordEncrypted?: string;
  fromEmail: string;
  fromName?: string;
}

export interface GoogleConfiguration {
  /** AES-256-GCM ciphertext of the OAuth refresh token. */
  refreshTokenEncrypted?: string;
  email?: string;
  connectedAt?: Date;
}

/** One email configuration per tenant. */
export interface EmailConfiguration {
  tenantId: Types.ObjectId;
  provider: EmailProviderName;
  smtp?: SmtpConfiguration;
  google?: GoogleConfiguration;
  notifications: EmailNotificationPreferences;
  /** Admins can pause outbound email without deleting the configuration. */
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type EmailConfigurationDocument = HydratedDocument<EmailConfiguration>;

const smtpSchema = new Schema<SmtpConfiguration>(
  {
    host: { type: String, required: true, trim: true, maxlength: 255 },
    port: { type: Number, required: true, min: 1, max: 65535 },
    secure: { type: Boolean, required: true, default: false },
    requireTLS: { type: Boolean, required: true, default: true },
    user: { type: String, trim: true, maxlength: 255 },
    passwordEncrypted: { type: String },
    fromEmail: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    fromName: { type: String, trim: true, maxlength: 120 },
  },
  { _id: false },
);

const googleSchema = new Schema<GoogleConfiguration>(
  {
    refreshTokenEncrypted: { type: String },
    email: { type: String, trim: true, lowercase: true, maxlength: 254 },
    connectedAt: { type: Date },
  },
  { _id: false },
);

const notificationsSchema = new Schema<EmailNotificationPreferences>(
  {
    ticketCreated: { type: Boolean, required: true, default: true },
    ticketAssigned: { type: Boolean, required: true, default: true },
    publicReply: { type: Boolean, required: true, default: true },
    statusChanged: { type: Boolean, required: true, default: true },
    priorityChanged: { type: Boolean, required: true, default: true },
  },
  { _id: false },
);

export const emailConfigurationSchema = new Schema<EmailConfiguration>(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant", required: true, unique: true },
    provider: {
      type: String,
      required: true,
      enum: Object.values(EMAIL_PROVIDER),
      default: EMAIL_PROVIDER.SMTP,
    },
    smtp: { type: smtpSchema },
    google: { type: googleSchema },
    enabled: { type: Boolean, required: true, default: true },
    notifications: {
      type: notificationsSchema,
      required: true,
      default: () => ({
        ticketCreated: true,
        ticketAssigned: true,
        publicReply: true,
        statusChanged: true,
        priorityChanged: true,
      }),
    },
  },
  { timestamps: true },
);

// One configuration per tenant. The unique index is declared once, on the
// tenantId field above, to avoid a duplicate schema index warning.

export const EmailConfigurationModel: Model<EmailConfiguration> =
  (mongoose.models.EmailConfiguration as Model<EmailConfiguration> | undefined) ??
  mongoose.model<EmailConfiguration>("EmailConfiguration", emailConfigurationSchema);


