"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { isNavItemActive, navItemsForRole, type NavItem } from "@/lib/navigation";
import type { UserRole } from "@/lib/types";

interface DockNavigationProps {
  role: UserRole;
}

/** Floating bottom dock that replaces the legacy sidebar navigation. */
export function DockNavigation({ role }: DockNavigationProps) {
  const pathname = usePathname();
  const prefersReducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  const items = navItemsForRole(role);
  // Customer and agent ticket pages are full-screen chats; the dock would cover the composer.
  const hideDock =
    (role === "CUSTOMER" || role === "AGENT") && /^\/tickets\/[^/]+\/?$/.test(pathname);

  // useReducedMotion() reads a browser-only media query, so its value differs
  // from the server on the very first client render. Apply it only after
  // mounting to keep hydration attributes identical.
  useEffect(() => {
    setMounted(true);
  }, []);

  if (hideDock) return null;

  const reduceMotion = mounted ? (prefersReducedMotion ?? false) : false;

  return (
    <div className="dock-root">
      <motion.nav
        className={items.length > 6 ? "dock dock--wide" : "dock"}
        aria-label="Main navigation"
        initial={{ y: 96, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={
          reduceMotion
            ? { duration: 0 }
            : { type: "spring", stiffness: 260, damping: 28 }
        }
      >
        <ul className="dock-list">
          {items.map((item) => (
            <li key={item.href}>
              <DockLink
                item={item}
                active={isNavItemActive(pathname, item.href)}
                reduceMotion={reduceMotion}
              />
            </li>
          ))}
        </ul>
      </motion.nav>
    </div>
  );
}

interface DockLinkProps {
  item: NavItem;
  active: boolean;
  reduceMotion: boolean;
}

function DockLink({ item, active, reduceMotion }: DockLinkProps) {
  const [labelOpen, setLabelOpen] = useState(false);
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      className={active ? "dock-link dock-link--active" : "dock-link"}
      aria-label={item.label}
      aria-current={active ? "page" : undefined}
      onMouseEnter={() => setLabelOpen(true)}
      onMouseLeave={() => setLabelOpen(false)}
      onFocus={() => setLabelOpen(true)}
      onBlur={() => setLabelOpen(false)}
    >
      <AnimatePresence>
        {labelOpen ? (
          <motion.span
            className="dock-tooltip"
            aria-hidden="true"
            initial={{ opacity: 0, y: 6, x: "-50%", scale: 0.96 }}
            animate={{ opacity: 1, y: 0, x: "-50%", scale: 1 }}
            exit={{ opacity: 0, y: 4, x: "-50%", scale: 0.96 }}
            transition={{ duration: reduceMotion ? 0 : 0.16, ease: "easeOut" }}
          >
            {item.label}
          </motion.span>
        ) : null}
      </AnimatePresence>

      <motion.span
        className="dock-icon"
        aria-hidden="true"
        whileHover={reduceMotion ? undefined : { y: -5, scale: 1.12 }}
        whileTap={reduceMotion ? undefined : { scale: 0.94 }}
        transition={{ type: "spring", stiffness: 420, damping: 24 }}
      >
        <Icon size={20} strokeWidth={active ? 2.2 : 1.9} />
      </motion.span>

      {active ? (
        <motion.span
          className="dock-indicator"
          layoutId="dock-active-indicator"
          transition={
            reduceMotion
              ? { duration: 0 }
              : { type: "spring", stiffness: 380, damping: 30 }
          }
        />
      ) : null}
    </Link>
  );
}

