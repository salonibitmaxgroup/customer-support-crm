import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

/** A support team is active or inactive inside one tenant. */
export const TEAM_STATUS = {
  ACTIVE: "ACTIVE",
  INACTIVE: "INACTIVE",
} as const;

export type TeamStatus = (typeof TEAM_STATUS)[keyof typeof TEAM_STATUS];

/** Shape of a Team document stored in MongoDB. */
export interface Team {
  tenantId: Types.ObjectId;
  name: string;
  description?: string;
  status: TeamStatus;
  memberIds: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

export type TeamDocument = HydratedDocument<Team>;

export const teamSchema = new Schema<Team>(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant", required: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 500 },
    status: {
      type: String,
      required: true,
      enum: Object.values(TEAM_STATUS),
      default: TEAM_STATUS.ACTIVE,
    },
    memberIds: { type: [Schema.Types.ObjectId], ref: "User", default: [] },
  },
  { timestamps: true },
);

// Team names are unique inside one tenant, never across tenants.
teamSchema.index({ tenantId: 1, name: 1 }, { unique: true });
teamSchema.index({ tenantId: 1, status: 1 });
teamSchema.index({ tenantId: 1, memberIds: 1 });

export const TeamModel: Model<Team> =
  (mongoose.models.Team as Model<Team> | undefined) ??
  mongoose.model<Team>("Team", teamSchema);
