import { createRelayPost } from "@/lib/email-relay";

// Nodemailer and node:crypto require the Node.js runtime, not Edge.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Leave room for the relay timeout to return a structured response.
export const maxDuration = 30;

const handleRelay = createRelayPost();

/** Protected machine-to-machine relay: Bearer secret, never a public relay. */
export async function POST(request: Request): Promise<Response> {
  return handleRelay(request);
}
