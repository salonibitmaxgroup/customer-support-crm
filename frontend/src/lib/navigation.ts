import {
  Bot,
  Building2,
  LayoutDashboard,
  ScrollText,
  Settings,
  Ticket,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { UserRole } from "@/lib/types";
import { ADMIN_NAV_ITEMS } from "./admin-navigation";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

/** Platform-administration destinations, in dock order. */
export const SUPER_ADMIN_NAV_ITEMS: NavItem[] = [
  { href: "/super-admin", label: "Dashboard", icon: LayoutDashboard },
  { href: "/super-admin/companies", label: "Companies", icon: Building2 },
  { href: "/super-admin/administrators", label: "Administrators", icon: UserCog },
  { href: "/super-admin/users", label: "Users", icon: Users },
  { href: "/super-admin/audit-logs", label: "Audit logs", icon: ScrollText },
];

/** Primary navigation destinations, in dock order. */
export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/tickets", label: "Tickets", icon: Ticket },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/agents", label: "Agents", icon: Bot },
  { href: "/settings", label: "Settings", icon: Settings },
];

/**
 * Routes that non-admin tenant users may open. The customers and agents
 * directories render an admin-only notice for AGENT and CUSTOMER, so they are
 * hidden from the dock for those roles. Authorization itself stays in the pages
 * and the backend.
 */
const NON_ADMIN_HREFS = new Set(["/", "/tickets", "/settings"]);

export function navItemsForRole(role: UserRole): NavItem[] {
  if (role === "SUPER_ADMIN") return SUPER_ADMIN_NAV_ITEMS;
  if (role === "ADMIN") return ADMIN_NAV_ITEMS;
  const items = NAV_ITEMS.filter((item) => NON_ADMIN_HREFS.has(item.href));
  if (role === "CUSTOMER") {
    return items.map((item) =>
      item.href === "/tickets" ? { ...item, label: "My tickets" } : item,
    );
  }
  return items;
}

export function isNavItemActive(pathname: string, href: string): boolean {
  // Root destinations are exact matches; their children are separate items.
  if (href === "/" || href === "/admin" || href === "/super-admin") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}
