import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

/**
 * Roles a User can hold.
 * SUPER_ADMIN is a platform-level role; every other role belongs to one tenant.
 */
export const USER_ROLE = {
  SUPER_ADMIN: "SUPER_ADMIN",
  ADMIN: "ADMIN",
  AGENT: "AGENT",
  CUSTOMER: "CUSTOMER",
} as const;

export type UserRole = (typeof USER_ROLE)[keyof typeof USER_ROLE];

export const USER_STATUS = {
  ACTIVE: "ACTIVE",
  SUSPENDED: "SUSPENDED",
} as const;

export type UserStatus = (typeof USER_STATUS)[keyof typeof USER_STATUS];

/** Shape of a User document stored in MongoDB. */
export interface User {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  status: UserStatus;
  tenantId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export type UserDocument = HydratedDocument<User>;

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const userSchema = new Schema<User>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      match: [emailPattern, "Email must be a valid email address"],
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      required: true,
      enum: Object.values(USER_ROLE),
    },
    status: {
      type: String,
      required: true,
      enum: Object.values(USER_STATUS),
      default: USER_STATUS.ACTIVE,
    },
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      // Normalise null to absent so the Super Admin partial index applies.
      set: (value: Types.ObjectId | null | undefined) => (value == null ? undefined : value),
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        delete (ret as { passwordHash?: string }).passwordHash;
        return ret;
      },
    },
    toObject: {
      transform: (_doc, ret) => {
        delete (ret as { passwordHash?: string }).passwordHash;
        return ret;
      },
    },
  },
);

// Cross-field tenant rules. A pre-validate hook runs on every document
// validation, including when tenantId is undefined.
userSchema.pre("validate", function () {
  if (this.role === USER_ROLE.SUPER_ADMIN) {
    if (this.tenantId != null) {
      this.invalidate("tenantId", "SUPER_ADMIN users must not have a tenantId");
    }
  } else if (this.role && this.tenantId == null) {
    this.invalidate("tenantId", "tenantId is required for ADMIN, AGENT and CUSTOMER users");
  }
});

// Tenant users: one email per tenant.
userSchema.index(
  { tenantId: 1, email: 1 },
  { unique: true, partialFilterExpression: { tenantId: { $type: "objectId" } } },
);

// Platform super admins: one global email when there is no tenantId.
userSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { tenantId: { $exists: false } } },
);

// Role lookups inside a tenant.
userSchema.index({ tenantId: 1, role: 1 });

// Reuse an existing compiled model during hot reload instead of recompiling it.
export const UserModel: Model<User> =
  (mongoose.models.User as Model<User> | undefined) ??
  mongoose.model<User>("User", userSchema);
