"use server";

import { redirect } from "next/navigation";
import { clearSessionCookies } from "@/lib/session";

/** Delete the HttpOnly session cookies and return to the login page. */
export async function logoutAction(): Promise<void> {
  await clearSessionCookies();
  redirect("/login");
}
