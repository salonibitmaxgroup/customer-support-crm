import bcrypt from "bcryptjs";

const BCRYPT_WORK_FACTOR = 12;

// Reject input the bcrypt algorithm would silently truncate.
const assertPasswordInput = (password: string): void => {
  if (typeof password !== "string" || password.length === 0) {
    throw new Error("Password must not be empty");
  }
  if (bcrypt.truncates(password)) {
    throw new Error("Password must not exceed 72 bytes when UTF-8 encoded");
  }
};

/** Hash a password with bcrypt using a work factor of 12. */
export async function hashPassword(password: string): Promise<string> {
  assertPasswordInput(password);
  return bcrypt.hash(password, BCRYPT_WORK_FACTOR);
}

/** Compare a plaintext password with a stored bcrypt hash. */
export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  assertPasswordInput(password);
  return bcrypt.compare(password, passwordHash);
}
