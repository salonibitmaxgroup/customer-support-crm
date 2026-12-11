import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { getRoleOverview } from "@/lib/admin";

export const metadata: Metadata = { title: "Roles & permissions" };

export default async function AdminRolesPage() {
  const overview = await getRoleOverview();
  return (
    <div className="page">
      <PageHeader
        eyebrow="Administration"
        title="Roles & permissions"
        description="What each role can do. Every rule is enforced by the backend, not only hidden in the interface."
      />
      <div className="role-grid">
        {overview.items.map((role) => (
          <section className="panel role-card" key={role.role} data-reveal>
            <div className="panel-header">
              <h2 className="panel-title">{role.label}</h2>
              <ShieldCheck size={17} aria-hidden="true" />
            </div>
            <p className="muted small">{role.description}</p>
            <ul className="role-capabilities">
              {role.capabilities.map((capability) => (
                <li key={capability}>{capability}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div className="notice">
        <div>
          <strong>{overview.customRolesSupported ? "Custom roles are supported." : "Custom roles are not supported."}</strong>
          <p>
            {overview.customRolesSupported
              ? "Role definitions are managed by the platform."
              : "This architecture uses fixed roles. A custom role system needs a dedicated permission model before it can be added."}
          </p>
        </div>
      </div>
    </div>
  );
}
