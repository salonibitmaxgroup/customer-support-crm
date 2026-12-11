import { readSession, setSessionCookies, type SessionTokens } from "./session";

/** Base URL of the Express API. Override with API_URL when it is not local. */
export const API_URL = process.env.API_URL ?? "http://localhost:4000";

/** Error carrying a safe status and message from the API. */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code?: string;

  constructor(statusCode: number, message: string, code?: string) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

/** The API rejected the session, or there is no session at all. */
export class UnauthorizedError extends ApiError {
  constructor(message = "Your session has expired. Please sign in again.") {
    super(401, message, "UNAUTHORIZED");
    this.name = "UnauthorizedError";
  }
}

interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
  };
}

async function send(url: string, init: RequestInit, accessToken?: string): Promise<Response> {
  const headers = new Headers(init.headers);
  if (accessToken) {
    headers.set("authorization", `Bearer ${accessToken}`);
  }
  if (init.body !== undefined && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  try {
    return await fetch(url, { ...init, headers, cache: "no-store" });
  } catch {
    // Network-level failure (API down, DNS error, connection refused). Never
    // treat this as an authentication problem: cookies stay untouched.
    throw new ApiError(
      503,
      "Cannot reach the API server. Please try again in a moment.",
      "API_UNAVAILABLE",
    );
  }
}

async function refreshTokens(refreshToken: string): Promise<SessionTokens | null> {
  try {
    const response = await fetch(`${API_URL}/api/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const data = (await response.json()) as Partial<SessionTokens>;
    if (typeof data.accessToken !== "string" || typeof data.refreshToken !== "string") {
      return null;
    }
    return { accessToken: data.accessToken, refreshToken: data.refreshToken };
  } catch {
    return null;
  }
}

async function persistRefreshedTokens(tokens: SessionTokens): Promise<void> {
  try {
    await setSessionCookies(tokens);
  } catch {
    // Server Components cannot write cookies. The refreshed token is still
    // used for this request; the next request refreshes again if needed.
  }
}

/**
 * Call the Express API with the session from the HttpOnly cookies.
 * On a 401 it refreshes the session once, then retries the request.
 */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const session = await readSession();
  if (!session.accessToken && !session.refreshToken) {
    throw new UnauthorizedError("You are not signed in.");
  }

  const url = `${API_URL}${path}`;
  let accessToken = session.accessToken;
  let response = await send(url, init, accessToken);

  if (response.status === 401 && session.refreshToken) {
    const refreshed = await refreshTokens(session.refreshToken);
    if (refreshed) {
      await persistRefreshedTokens(refreshed);
      accessToken = refreshed.accessToken;
      response = await send(url, init, accessToken);
    }
  }

  if (response.status === 401) {
    throw new UnauthorizedError();
  }

  const data: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const error = (data as ApiErrorBody | null)?.error;
    throw new ApiError(
      response.status,
      error?.message ?? `Request failed with status ${response.status}`,
      error?.code,
    );
  }

  return data as T;
}
