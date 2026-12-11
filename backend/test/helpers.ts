import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import { createLogger } from "@crm/logger";

export const TEST_JWT_SECRET = "test-secret-that-is-long-enough-for-hs256-signing";

export const silentLogger = createLogger({ service: "api-test", level: "silent" });

/** Start the app on a random port for one test, then close it. */
export async function withServer(
  app: Express,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const server = app.listen(0);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
