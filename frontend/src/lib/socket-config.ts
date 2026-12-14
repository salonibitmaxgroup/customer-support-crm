/**
 * Resolve the Socket.IO origin from build-time and runtime configuration.
 *
 * `NEXT_PUBLIC_SOCKET_URL` is the explicit override. `API_URL` points at the
 * same Express server and is available wherever the app renders on the
 * server, so production does not depend on a `NEXT_PUBLIC_*` value being
 * present at build time.
 *
 * Blank values count as unset. Passing "" to `io()` does not mean "current
 * origin": the client parses it into a malformed `https://:443` URL, so the
 * connection fails and the UI shows Offline.
 */
export function resolveSocketUrl(
  configured: string | undefined,
  apiUrl: string | undefined,
): string | null {
  const candidate = configured?.trim() || apiUrl?.trim();
  if (!candidate) return null;
  return candidate.replace(/\/+$/, "");
}
