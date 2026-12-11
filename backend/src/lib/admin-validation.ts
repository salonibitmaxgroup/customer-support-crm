import { z } from "zod";
import {
  TICKET_CHANNEL,
  TICKET_PRIORITY,
  TICKET_STATUS,
  USER_ROLE,
  USER_STATUS,
  type TicketChannel,
  type TicketPriority,
  type TicketStatus,
  type UserStatus,
} from "@crm/database";
import { TEAM_STATUS, type TeamStatus } from "@crm/database";
import { OBJECT_ID_PATTERN } from "./ticket-validation.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
    message: "Password must not exceed 72 bytes when UTF-8 encoded",
  });

export const adminIdParamsSchema = z.object({
  id: z.string().regex(OBJECT_ID_PATTERN, "Id is invalid"),
});

export const adminMemberParamsSchema = z.object({
  id: z.string().regex(OBJECT_ID_PATTERN, "Team id is invalid"),
  agentId: z.string().regex(OBJECT_ID_PATTERN, "Agent id is invalid"),
});

const manageableRoleSchema = z.enum([
  USER_ROLE.ADMIN,
  USER_ROLE.AGENT,
  USER_ROLE.CUSTOMER,
] as ["ADMIN", "AGENT", "CUSTOMER"]);

const userStatusSchema = z.enum(
  Object.values(USER_STATUS) as [UserStatus, ...UserStatus[]],
);

export const adminUserListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  role: manageableRoleSchema.optional(),
  status: userStatusSchema.optional(),
  search: z.string().trim().min(1).max(200).optional(),
});

export const createAdminUserSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(120),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(254)
      .regex(EMAIL_PATTERN, "Email must be a valid email address"),
    password: passwordSchema,
    role: manageableRoleSchema,
  })
  .strict();

export const updateAdminUserSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(254)
      .regex(EMAIL_PATTERN, "Email must be a valid email address")
      .optional(),
    role: manageableRoleSchema.optional(),
    status: userStatusSchema.optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, {
    message: "At least one field is required",
  });

export const resetUserPasswordSchema = z
  .object({ password: passwordSchema })
  .strict();

const teamStatusSchema = z.enum(
  Object.values(TEAM_STATUS) as [TeamStatus, ...TeamStatus[]],
);

export const teamListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: teamStatusSchema.optional(),
  search: z.string().trim().min(1).max(200).optional(),
});

export const createTeamSchema = z
  .object({
    name: z.string().trim().min(2, "Name is too short").max(80),
    description: z.string().trim().max(500).optional(),
    memberIds: z.array(z.string().regex(OBJECT_ID_PATTERN)).max(100).optional(),
  })
  .strict();

export const updateTeamSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(500).optional(),
    status: teamStatusSchema.optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, {
    message: "At least one field is required",
  });

export const teamMemberSchema = z
  .object({ agentId: z.string().regex(OBJECT_ID_PATTERN, "Agent id is invalid") })
  .strict();

const routingTargetSchema = z
  .object({
    agentId: z.string().regex(OBJECT_ID_PATTERN).optional(),
    teamId: z.string().regex(OBJECT_ID_PATTERN).optional(),
  })
  .strict()
  .refine((value) => value.agentId !== undefined || value.teamId !== undefined, {
    message: "A rule needs an agent or a team",
  });

const priorityRuleSchema = routingTargetSchema.and(
  z.object({ priority: z.enum(Object.values(TICKET_PRIORITY) as [TicketPriority, ...TicketPriority[]]) }),
);

const channelRuleSchema = routingTargetSchema.and(
  z.object({ channel: z.enum(Object.values(TICKET_CHANNEL) as [TicketChannel, ...TicketChannel[]]) }),
);

export const updateRoutingSchema = z
  .object({
    defaultAssignment: z.enum(["MANUAL", "DEFAULT_AGENT", "DEFAULT_TEAM"]),
    defaultAgentId: z.string().regex(OBJECT_ID_PATTERN).optional(),
    defaultTeamId: z.string().regex(OBJECT_ID_PATTERN).optional(),
    priorityRules: z.array(priorityRuleSchema).max(4).default([]),
    channelRules: z.array(channelRuleSchema).max(3).default([]),
    unassignedHandling: z.enum(["QUEUE", "ASSIGN_DEFAULT"]),
  })
  .strict()
  .refine(
    (value) => value.defaultAssignment !== "DEFAULT_AGENT" || value.defaultAgentId !== undefined,
    { message: "Select a default agent", path: ["defaultAgentId"] },
  )
  .refine(
    (value) => value.defaultAssignment !== "DEFAULT_TEAM" || value.defaultTeamId !== undefined,
    { message: "Select a default team", path: ["defaultTeamId"] },
  );

export const mailboxStatusSchema = z.object({ enabled: z.boolean() }).strict();

export const adminTicketListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(Object.values(TICKET_STATUS) as [TicketStatus, ...TicketStatus[]]).optional(),
  priority: z.enum(Object.values(TICKET_PRIORITY) as [TicketPriority, ...TicketPriority[]]).optional(),
  channel: z.enum(Object.values(TICKET_CHANNEL) as [TicketChannel, ...TicketChannel[]]).optional(),
  assignedAgentId: z.string().regex(OBJECT_ID_PATTERN).optional(),
  unassigned: z.enum(["true", "false"]).optional(),
  search: z.string().trim().min(1).max(200).optional(),
  sortBy: z.enum(["createdAt", "updatedAt"]).default("createdAt"),
  sortDir: z.enum(["asc", "desc"]).default("desc"),
});

const dateParamSchema = z
  .string()
  .trim()
  .refine((value) => !Number.isNaN(new Date(value).getTime()), "Date is invalid")
  .optional();

export const reportQuerySchema = z.object({
  from: dateParamSchema,
  to: dateParamSchema,
  groupBy: z.enum(["day", "week", "month"]).default("day"),
});

export const overviewQuerySchema = z.object({
  from: dateParamSchema,
  to: dateParamSchema,
  groupBy: z.enum(["day", "week", "month"]).default("day"),
});

export type AdminUserListQueryInput = z.infer<typeof adminUserListQuerySchema>;
export type CreateAdminUserBody = z.infer<typeof createAdminUserSchema>;
export type UpdateAdminUserBody = z.infer<typeof updateAdminUserSchema>;
export type TeamListQueryInput = z.infer<typeof teamListQuerySchema>;
export type CreateTeamBody = z.infer<typeof createTeamSchema>;
export type UpdateTeamBody = z.infer<typeof updateTeamSchema>;
export type UpdateRoutingBody = z.infer<typeof updateRoutingSchema>;
export type AdminTicketListQueryInput = z.infer<typeof adminTicketListQuerySchema>;
export type ReportQueryInput = z.infer<typeof reportQuerySchema>;
