import { z } from "zod";
import { HttpError } from "./http-error.js";

// Same rules as the Tenant and User models.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TENANT_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .regex(EMAIL_PATTERN, "Email must be a valid email address"),
  password: z.string().min(1, "Password is required"),
  // Required for tenant users. Omitted for a platform Super Admin.
  tenantSlug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(TENANT_SLUG_PATTERN, "Company slug is invalid")
    .optional(),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required"),
});

export type RefreshInput = z.infer<typeof refreshSchema>;

/** Validate an untrusted request body and throw a safe 400 error on failure. */
export function parseBody<T>(schema: z.ZodType<T>, body: unknown, label = "Request body"): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join(".") || "body",
      message: issue.message,
    }));
    throw new HttpError(400, "VALIDATION_ERROR", `${label} is invalid`, details);
  }
  return result.data;
}
