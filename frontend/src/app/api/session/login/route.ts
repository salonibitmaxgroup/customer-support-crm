import { NextResponse } from "next/server";
import { API_URL } from "@/lib/api";
import { setSessionCookies } from "@/lib/session";

interface LoginBody {
  email?: unknown;
  password?: unknown;
  tenantSlug?: unknown;
}

interface LoginResponseBody {
  accessToken?: unknown;
  refreshToken?: unknown;
  error?: { message?: string };
}

/**
 * Browser -> this Route Handler -> Express API.
 * Tokens never reach the browser: they are stored in HttpOnly cookies.
 */
export async function POST(request: Request) {
  let body: LoginBody;
  try {
    body = (await request.json()) as LoginBody;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const tenantSlug = typeof body.tenantSlug === "string" ? body.tenantSlug.trim() : "";

  if (!email || !password) {
    return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
  }

  const payload: { email: string; password: string; tenantSlug?: string } = {
    email,
    password,
  };
  if (tenantSlug) payload.tenantSlug = tenantSlug;

  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
  } catch {
    return NextResponse.json(
      { error: "Cannot reach the API server. Is the backend running?" },
      { status: 503 },
    );
  }

  const data = (await response.json().catch(() => null)) as LoginResponseBody | null;

  if (!response.ok) {
    return NextResponse.json(
      { error: data?.error?.message ?? "Login failed." },
      { status: response.status },
    );
  }

  if (typeof data?.accessToken !== "string" || typeof data.refreshToken !== "string") {
    return NextResponse.json(
      { error: "The API returned an invalid login response." },
      { status: 502 },
    );
  }

  await setSessionCookies({
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
  });

  return NextResponse.json({ ok: true });
}
