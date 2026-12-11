import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

/** Backend root, derived from this file (backend/src/lib -> backend). */
export const REPOSITORY_ROOT = path.resolve(import.meta.dirname, "../..");

export const DEFAULT_ENV_FILE = path.join(REPOSITORY_ROOT, ".env");

/**
 * Load an environment file into process.env.
 *
 * Variables that already exist in the environment are never overwritten, so
 * shell-provided values always win. A missing file is a no-op: configuration
 * may still come entirely from the process environment.
 *
 * Nothing is logged here, so file contents never reach the console.
 */
export function loadEnvironment(envFile?: string): void {
  const resolved = path.resolve(envFile ?? DEFAULT_ENV_FILE);
  if (!existsSync(resolved)) return;

  const parsed = parseEnv(readFileSync(resolved, "utf8"));
  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}
