import { z } from "zod";
import { TENANT_STATUS, USER_ROLE, USER_STATUS } from "@crm/database";
import { OBJECT_ID_PATTERN } from "./ticket-validation.js";

// Same rule as the User model.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
    message: "Password must not exceed 72 bytes when UTF-8 encoded",
  });

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "Email is too long")
  .regex(EMAIL_PATTERN, "Email must be a valid email address");

const nameSchema = z.string().trim().min(1, "Name is required").max(120, "Name is too long");

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Slug is too short")
  .max(80, "Slug is too long")
  .regex(SLUG_PATTERN, "Slug must contain lowercase letters, numbers and single hyphens only");

const objectIdSchema = (label: string) => z.string().regex(OBJECT_ID_PATTERN, `${label} is invalid`);

const pageSchema = z.coerce.number().int().min(1).default(1);
const limitSchema = z.coerce.number().int().min(1).max(100).default(20);

const tenantStatusSchema = z.enum(
  Object.values(TENANT_STATUS) as ["ACTIVE", "SUSPENDED"],
);
const userStatusSchema = z.enum(Object.values(USER_STATUS) as ["ACTIVE", "SUSPENDED"]);
const userRoleSchema = z.enum(
  Object.values(USER_ROLE) as ["SUPER_ADMIN", "ADMIN", "AGENT", "CUSTOMER"],
);

export const platformTenantIdParamsSchema = z.object({
  id: objectIdSchema("Company id"),
});

export const platformUserIdParamsSchema = z.object({
  id: objectIdSchema("User id"),
});

const firstAdminSchema = z
  .object({
    name: nameSchema,
    email: emailSchema,
    password: passwordSchema,
  })
  .strict();

// status and id are server-controlled, so they are deliberately absent.
export const createPlatformTenantSchema = z
  .object({
    name: z.string().trim().min(2, "Company name is too short").max(120, "Company name is too long"),
    slug: slugSchema,
    admin: firstAdminSchema.optional(),
  })
  .strict();

export const updatePlatformTenantSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Company name is too short")
      .max(120, "Company name is too long")
      .optional(),
    slug: slugSchema.optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, {
    message: "At least one field is required",
  });

export const platformTenantListQuerySchema = z.object({
  page: pageSchema,
  limit: limitSchema,
  status: tenantStatusSchema.optional(),
  search: z.string().trim().min(1).max(200, "Search text is too long").optional(),
});

export const createPlatformAdministratorSchema = z
  .object({
    tenantId: objectIdSchema("Company id"),
    name: nameSchema,
    email: emailSchema,
    password: passwordSchema,
  })
  .strict();

export const updatePlatformAdministratorSchema = z
  .object({
    status: userStatusSchema,
  })
  .strict();

export const platformAdministratorListQuerySchema = z.object({
  page: pageSchema,
  limit: limitSchema,
  tenantId: objectIdSchema("Company id").optional(),
  status: userStatusSchema.optional(),
  search: z.string().trim().min(1).max(200, "Search text is too long").optional(),
});

export const platformUserListQuerySchema = z.object({
  page: pageSchema,
  limit: limitSchema,
  role: userRoleSchema.optional(),
  tenantId: objectIdSchema("Company id").optional(),
  status: userStatusSchema.optional(),
  search: z.string().trim().min(1).max(200, "Search text is too long").optional(),
});

export const platformAuditLogListQuerySchema = z.object({
  page: pageSchema,
  limit: limitSchema,
  action: z.string().trim().min(1).max(80).optional(),
  tenantId: objectIdSchema("Company id").optional(),
});

export type CreatePlatformTenantBody = z.infer<typeof createPlatformTenantSchema>;
export type UpdatePlatformTenantBody = z.infer<typeof updatePlatformTenantSchema>;
export type PlatformTenantListQueryInput = z.infer<typeof platformTenantListQuerySchema>;
export type CreatePlatformAdministratorBody = z.infer<typeof createPlatformAdministratorSchema>;
export type UpdatePlatformAdministratorBody = z.infer<typeof updatePlatformAdministratorSchema>;
export type PlatformAdministratorListQueryInput = z.infer<
  typeof platformAdministratorListQuerySchema
>;
export type PlatformUserListQueryInput = z.infer<typeof platformUserListQuerySchema>;
export type PlatformAuditLogListQueryInput = z.infer<typeof platformAuditLogListQuerySchema>;