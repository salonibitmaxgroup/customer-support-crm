import { hashPassword } from "@crm/auth";
import {
  PLATFORM_AUDIT_ACTION,
  PlatformAuditModel,
  USER_ROLE,
  USER_STATUS,
  UserModel,
} from "@crm/database";

// Same rule as the User model.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface BootstrapSuperAdminInput {
  name: string;
  email: string;
  password: string;
}

export interface BootstrapSuperAdminResult {
  created: boolean;
  email: string;
  userId?: string;
}

/**
 * Create the first Super Admin from operator-provided credentials.
 *
 * Safety rules:
 * - never runs when a Super Admin already exists;
 * - refuses an email that is already used;
 * - always assigns SUPER_ADMIN and never a tenantId;
 * - never returns or logs the password or its hash.
 */
export async function bootstrapSuperAdmin(
  input: BootstrapSuperAdminInput,
): Promise<BootstrapSuperAdminResult> {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();

  if (!name) throw new Error("Super Admin name is required");
  if (!EMAIL_PATTERN.test(email)) throw new Error("Super Admin email is invalid");
  if (input.password.length < 8) {
    throw new Error("Super Admin password must be at least 8 characters");
  }
  if (Buffer.byteLength(input.password, "utf8") > 72) {
    throw new Error("Super Admin password must not exceed 72 bytes when UTF-8 encoded");
  }

  // One platform owner: never create a second bootstrap account.
  const existingSuperAdmins = await UserModel.countDocuments({ role: USER_ROLE.SUPER_ADMIN });
  if (existingSuperAdmins > 0) {
    return { created: false, email };
  }

  const existingEmail = await UserModel.findOne({ email });
  if (existingEmail) throw new Error("An account with that email already exists");

  const passwordHash = await hashPassword(input.password);
  const created = await UserModel.create({
    name,
    email,
    passwordHash,
    // The server assigns the role, and a Super Admin has no tenant.
    role: USER_ROLE.SUPER_ADMIN,
    status: USER_STATUS.ACTIVE,
  });

  // Two concurrent bootstrap runs could both pass the check above. The oldest
  // account wins deterministically and every later run removes its own record.
  const oldest = await UserModel.findOne({ role: USER_ROLE.SUPER_ADMIN }).sort({
    createdAt: 1,
    _id: 1,
  });
  if (!oldest || oldest._id.toString() !== created._id.toString()) {
    await UserModel.deleteOne({ _id: created._id });
    throw new Error("Another Super Admin was created concurrently. This run was rolled back.");
  }

  // The audit actor is the account that was just created.
  await PlatformAuditModel.create({
    actorId: created._id,
    actorRole: USER_ROLE.SUPER_ADMIN,
    action: PLATFORM_AUDIT_ACTION.SUPER_ADMIN_CREATED,
    targetType: "PLATFORM",
    targetId: created._id,
    description: "Initial Super Admin account bootstrapped",
  });

  return { created: true, email, userId: created._id.toString() };
}