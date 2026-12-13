import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

/**
 * Processing state of one received email. PROCESSING is only visible while a
 * message is being handled; FAILED rows are removed so a provider retry can
 * run again.
 */
export const INBOUND_EMAIL_STATUS = {
  PROCESSING: "PROCESSING",
  PROCESSED: "PROCESSED",
  IGNORED: "IGNORED",
} as const;

export type InboundEmailStatus =
  (typeof INBOUND_EMAIL_STATUS)[keyof typeof INBOUND_EMAIL_STATUS];

/** Idempotency record for inbound email. One row per tenant and Message-ID. */
export interface InboundEmail {
  tenantId: Types.ObjectId;
  messageId: string;
  from: string;
  to: string[];
  subject?: string;
  status: InboundEmailStatus;
  ticketId?: Types.ObjectId;
  commentId?: Types.ObjectId;
  /** Safe, non-sensitive reason for an ignored message. */
  reason?: string;
  receivedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type InboundEmailDocument = HydratedDocument<InboundEmail>;

export const inboundEmailSchema = new Schema<InboundEmail>(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant", required: true },
    messageId: { type: String, required: true, trim: true, maxlength: 998 },
    from: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    to: { type: [String], required: true, default: [] },
    subject: { type: String, trim: true, maxlength: 500 },
    status: {
      type: String,
      required: true,
      enum: Object.values(INBOUND_EMAIL_STATUS),
      default: INBOUND_EMAIL_STATUS.PROCESSING,
    },
    ticketId: { type: Schema.Types.ObjectId, ref: "Ticket" },
    commentId: { type: Schema.Types.ObjectId, ref: "Comment" },
    reason: { type: String, trim: true, maxlength: 200 },
    receivedAt: { type: Date, required: true },
  },
  { timestamps: true },
);

// A provider may deliver the same message more than once.
inboundEmailSchema.index({ tenantId: 1, messageId: 1 }, { unique: true });

export const InboundEmailModel: Model<InboundEmail> =
  (mongoose.models.InboundEmail as Model<InboundEmail> | undefined) ??
  mongoose.model<InboundEmail>("InboundEmail", inboundEmailSchema);
