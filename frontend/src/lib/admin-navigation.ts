import {
  LayoutDashboard,
  Mail,
  Route,
  Settings,
  ShieldCheck,
  Ticket,
  Users,
} from "lucide-react";
import type { UserRole } from "@/lib/types";
import type { NavItem } from "./navigation";

/** Tenant-admin destinations. Chat, ticket creation and reports are intentionally absent. */
export const ADMIN_NAV_ITEMS: NavItem[] = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/tickets", label: "Tickets", icon: Ticket },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/roles", label: "Roles & permissions", icon: ShieldCheck },
  { href: "/admin/mailboxes", label: "Mailboxes", icon: Mail },
  { href: "/admin/routing", label: "Ticket routing", icon: Route },
  { href: "/admin/settings", label: "Settings", icon: Settings },
];

export function adminNavItems(): NavItem[] {
  return ADMIN_NAV_ITEMS;
}

export function roleLabel(role: UserRole): string {
  if (role === "SUPER_ADMIN") return "Super admin";
  if (role === "ADMIN") return "Admin";
  if (role === "AGENT") return "Agent";
  return "Customer";
}
