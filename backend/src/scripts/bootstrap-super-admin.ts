import { loadEnvironment } from "../lib/load-env.js";

/**
 * Create the first Super Admin.
 *
 * Credentials come from the environment, never from arguments:
 *   MONGODB_URI, SUPER_ADMIN_BOOTSTRAP_EMAIL, SUPER_ADMIN_BOOTSTRAP_PASSWORD,
 *   SUPER_ADMIN_BOOTSTRAP_NAME (optional).
 *
 * The monorepo root environment file is loaded automatically, resolved from
 * this file's location rather than the current working directory. Variables
 * already set in the shell win. To read a different file, pass its path as the
 * first argument:
 *   pnpm --filter @crm/api bootstrap:super-admin -- <path-to-environment-file>
 *
 * The command is safe to run again: it does nothing when a Super Admin exists.
 */
loadEnvironment(process.argv[2]);

async function main(): Promise<void> {
  const { env } = process;
  const uri = env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is required");

  const email = env.SUPER_ADMIN_BOOTSTRAP_EMAIL ?? "";
  const password = env.SUPER_ADMIN_BOOTSTRAP_PASSWORD ?? "";
  const name = env.SUPER_ADMIN_BOOTSTRAP_NAME ?? "Platform Owner";

  // Load the database and bootstrap service only after the environment is
  // ready, so no module can read configuration too early.
  const [{ connectDatabase, disconnectDatabase }, { bootstrapSuperAdmin }] =
    await Promise.all([
      import("@crm/database"),
      import("../services/super-admin-bootstrap.service.js"),
    ]);

  await connectDatabase(uri);
  try {
    const result = await bootstrapSuperAdmin({ name, email, password });
    if (!result.created) {
      console.log("A Super Admin already exists. Nothing was created.");
      return;
    }
    console.log(`Super Admin created: ${result.email}`);
    console.log(
      "Sign in at /login with that email and password. No company slug is required.",
    );
  } finally {
    await disconnectDatabase();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "unknown error";
  // Never include the password or the password hash in output.
  console.error(`Super Admin bootstrap failed: ${message}`);
  process.exitCode = 1;
});
