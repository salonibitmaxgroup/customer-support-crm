import { cookies } from "next/headers";

/**
 * Session cookies are HttpOnly: browser JavaScript can never read them.
 * The Next.js server holds the tokens and calls the Express API on the
 * user's behalf, so no token is ever exposed to the page.
 */
export const ACCESS_TOKEN_COOKIE = "crm_access";
export const REFRESH_TOKEN_COOKIE = "crm_refresh";

const isProduction = process.env.NODE_ENV === "production";

// The backend issues 15 minute access tokens and 7 day refresh tokens.
const ACCESS_TOKEN_MAX_AGE = 15 * 60;
const REFRESH_TOKEN_MAX_AGE = 7 * 24 * 60 * 60;

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
}

export interface StoredSession {
  accessToken?: string;
  refreshToken?: string;
}

export async function readSession(): Promise<StoredSession> {
  const cookieStore = await cookies();
  return {
    accessToken: cookieStore.get(ACCESS_TOKEN_COOKIE)?.value,
    refreshToken: cookieStore.get(REFRESH_TOKEN_COOKIE)?.value,
  };
}

/** Write both session cookies. Only callable from Route Handlers or Server Actions. */
export async function setSessionCookies(tokens: SessionTokens): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(ACCESS_TOKEN_COOKIE, tokens.accessToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    path: "/",
    maxAge: ACCESS_TOKEN_MAX_AGE,
  });
  cookieStore.set(REFRESH_TOKEN_COOKIE, tokens.refreshToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    path: "/",
    maxAge: REFRESH_TOKEN_MAX_AGE,
  });
}

export async function clearSessionCookies(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(ACCESS_TOKEN_COOKIE);
  cookieStore.delete(REFRESH_TOKEN_COOKIE);
}
