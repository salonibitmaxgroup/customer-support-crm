import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";

/**
 * Tenant status values.
 * A SUSPENDED tenant keeps its data, but authentication will later deny access.
 */
export const TENANT_STATUS = {
  ACTIVE: "ACTIVE",
  SUSPENDED: "SUSPENDED",
} as const;

export type TenantStatus = (typeof TENANT_STATUS)[keyof typeof TENANT_STATUS];

/** Shape of a Tenant document stored in MongoDB. */
export interface Tenant {
  name: string;
  slug: string;
  status: TenantStatus;
  createdAt: Date;
  updatedAt: Date;
}

export type TenantDocument = HydratedDocument<Tenant>;

export const tenantSchema = new Schema<Tenant>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
      match: [
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
        "Slug must contain lowercase letters, numbers and single hyphens only",
      ],
    },
    status: {
      type: String,
      required: true,
      enum: Object.values(TENANT_STATUS),
      default: TENANT_STATUS.ACTIVE,
    },
  },
  {
    timestamps: true,
  },
);

// Reuse an existing compiled model during hot reload instead of recompiling it.
export const TenantModel: Model<Tenant> =
  (mongoose.models.Tenant as Model<Tenant> | undefined) ??
  mongoose.model<Tenant>("Tenant", tenantSchema);
