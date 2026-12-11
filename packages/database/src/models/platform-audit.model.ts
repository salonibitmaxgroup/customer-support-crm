import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

/** Platform-level audited actions. Values are stable and stored in MongoDB. */
export const PLATFORM_AUDIT_ACTION = {
  COMPANY_CREATED: "COMPANY_CREATED",
  COMPANY_UPDATED: "COMPANY_UPDATED",
  COMPANY_SUSPENDED: "COMPANY_SUSPENDED",
  COMPANY_REACTIVATED: "COMPANY_REACTIVATED",
  COMPANY_ADMIN_CREATED: "COMPANY_ADMIN_CREATED",
  COMPANY_ADMIN_ACTIVATED: "COMPANY_ADMIN_ACTIVATED",
  COMPANY_ADMIN_DEACTIVATED: "COMPANY_ADMIN_DEACTIVATED",
  SUPER_ADMIN_CREATED: "SUPER_ADMIN_CREATED",
  PLATFORM_SETTINGS_CHANGED: "PLATFORM_SETTINGS_CHANGED",
} as const;

export type PlatformAuditAction =
  (typeof PLATFORM_AUDIT_ACTION)[keyof typeof PLATFORM_AUDIT_ACTION];

/** One previous/new value pair. Never contains secrets. */
export interface PlatformAuditChange {
  field: string;
  from?: string | null;
  to?: string | null;
}

/** Shape of a platform audit record stored in MongoDB. */
export interface PlatformAudit {
  actorId: Types.ObjectId;
  actorRole: string;
  action: PlatformAuditAction;
  targetType: string;
  targetId: Types.ObjectId;
  tenantId?: Types.ObjectId;
  description: string;
  changes?: PlatformAuditChange[];
  createdAt: Date;
  updatedAt: Date;
}

export type PlatformAuditDocument = HydratedDocument<PlatformAudit>;

const platformAuditChangeSchema = new Schema<PlatformAuditChange>(
  {
    field: { type: String, required: true },
    from: { type: String, default: null },
    to: { type: String, default: null },
  },
  { _id: false },
);

export const platformAuditSchema = new Schema<PlatformAudit>(
  {
    actorId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    actorRole: {
      type: String,
      required: true,
    },
    action: {
      type: String,
      required: true,
      enum: Object.values(PLATFORM_AUDIT_ACTION),
    },
    targetType: {
      type: String,
      required: true,
    },
    targetId: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    changes: {
      type: [platformAuditChangeSchema],
      default: undefined,
    },
  },
  {
    timestamps: true,
  },
);

// Newest first for the platform audit feed.
platformAuditSchema.index({ createdAt: -1 });

// Per-company audit history.
platformAuditSchema.index({ tenantId: 1, createdAt: -1 });

// Filter by action and by actor.
platformAuditSchema.index({ action: 1, createdAt: -1 });
platformAuditSchema.index({ actorId: 1, createdAt: -1 });

// Audit records are append-only: reject any mutation through the model.
const rejectMutation = function (): void {
  throw new Error("Platform audit records are immutable");
};
platformAuditSchema.pre("findOneAndUpdate", rejectMutation);
platformAuditSchema.pre("updateOne", rejectMutation);
platformAuditSchema.pre("findOneAndDelete", rejectMutation);
platformAuditSchema.pre("deleteOne", rejectMutation);
platformAuditSchema.pre("deleteMany", rejectMutation);

// Reuse an existing compiled model during hot reload instead of recompiling it.
export const PlatformAuditModel: Model<PlatformAudit> =
  (mongoose.models.PlatformAudit as Model<PlatformAudit> | undefined) ??
  mongoose.model<PlatformAudit>("PlatformAudit", platformAuditSchema);