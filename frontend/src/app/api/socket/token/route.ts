import { NextResponse } from "next/server";
import { ApiError, apiFetch } from "@/lib/api";

/**
 * Bridge between the HttpOnly session cookies and Socket.IO.
 * The browser receives only a 60 second, socket-only credential - never the
 * access or refresh token.
 */
export async function POST() {
  try {
    const data = await apiFetch<{ token: string; expiresIn: number }>(
      "/api/auth/socket-token",
      { method: "POST" },
    );
    return NextResponse.json(data);
  } catch (error) {
    if (error instanceof ApiError && error.statusCode === 401) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    return NextResponse.json({ error: "unavailable" }, { status: 502 });
  }
}
