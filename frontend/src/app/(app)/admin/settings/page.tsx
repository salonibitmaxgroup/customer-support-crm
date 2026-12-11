import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Mail, Route, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Admin settings" };

const links = [
  { href: "/settings/email", label: "Email settings", description: "SMTP, Gmail connection and notification preferences.", icon: Mail },
  { href: "/admin/mailboxes", label: "Mailbox status", description: "Enable, disable and test the company mailbox.", icon: Mail },
  { href: "/admin/routing", label: "Ticket routing", description: "Default assignment, priority and channel rules.", icon: Route },
  { href: "/admin/roles", label: "Roles & permissions", description: "What admins, agents and customers can do.", icon: ShieldCheck },
  { href: "/settings", label: "Workspace settings", description: "Account and workspace preferences.", icon: SlidersHorizontal },
];

export default function AdminSettingsPage() {
  return (
    <div className="page">
      <PageHeader eyebrow="Administration" title="Settings" description="Configuration for the support operation." />
      <section className="panel" data-reveal>
        <ul className="quick-links">
          {links.map(({ href, label, description, icon: Icon }) => (
            <li key={href}>
              <Link className="quick-link" href={href}>
                <span className="quick-link-icon" aria-hidden="true"><Icon size={17} /></span>
                <span className="quick-link-copy">
                  <span className="quick-link-label">{label}</span>
                  <span className="muted small">{description}</span>
                </span>
                <ChevronRight className="quick-link-arrow" size={16} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
