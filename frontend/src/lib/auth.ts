import { cache } from "react";
import { redirect } from "next/navigation";
import { ApiError, apiFetch, UnauthorizedError } from "./api";
import { readSession } from "./session";
import type { SessionUser } from "./types";

/**
 * Load the signed-in user from the API once per request. Cached so the
 * layout and the page share a single call.
 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const session = await readSession();
  if (!session.accessToken && !session.refreshToken) return null;

  try {
    const data = await apiFetch<{ user: SessionUser }>("/api/auth/me");
    return data.user;
  } catch (error) {
    if (error instanceof UnauthorizedError) return null;
    throw error;
  }
});

/** True when the API could not be reached at all (network-level failure). */
export function isApiUnavailable(error: unknown): boolean {
  return error instanceof ApiError && error.code === "API_UNAVAILABLE";
}

/** Redirect to the login page when there is no valid session. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}
