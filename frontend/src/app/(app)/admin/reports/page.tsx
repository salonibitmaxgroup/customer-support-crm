import { redirect } from "next/navigation";

/**
 * Reports is removed from the Admin panel for now. The reporting API and data
 * services stay available in the backend, so this route safely returns to the
 * dashboard instead of leaving old links or bookmarks broken.
 */
export default function AdminReportsPage() {
  redirect("/admin");
}
