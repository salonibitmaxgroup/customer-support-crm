import { z } from "zod";
import { USER_STATUS, type UserStatus } from "@crm/database";
import { OBJECT_ID_PATTERN } from "./ticket-validation.js";

// Same rule as the User model.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const customerStatusSchema = z.enum(
  Object.values(USER_STATUS) as [UserStatus, ...UserStatus[]],
);

export const customerIdParamsSchema = z.object({
  id: z.string().regex(OBJECT_ID_PATTERN, "Customer id is invalid"),
});

// role and tenantId are deliberately absent: the server assigns them, and
// strict mode rejects them if a client sends them.
export const createCustomerSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(120, "Name is too long"),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(254, "Email is too long")
      .regex(EMAIL_PATTERN, "Email must be a valid email address"),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
        message: "Password must not exceed 72 bytes when UTF-8 encoded",
      }),
  })
  .strict();

export const updateCustomerSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(120, "Name is too long").optional(),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(254, "Email is too long")
      .regex(EMAIL_PATTERN, "Email must be a valid email address")
      .optional(),
    status: customerStatusSchema.optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, {
    message: "At least one field is required",
  });

export const customerListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: customerStatusSchema.optional(),
  search: z.string().trim().min(1).max(200, "Search text is too long").optional(),
});

export type CreateCustomerBody = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerBody = z.infer<typeof updateCustomerSchema>;
export type CustomerListQueryInput = z.infer<typeof customerListQuerySchema>;
