import type { Metadata } from "next";
import { RoutingForm } from "@/components/admin/routing-form";
import { PageHeader } from "@/components/page-header";
import { getRoutingSettings, listTeams } from "@/lib/admin";
import { listAgents } from "@/lib/agents";

export const metadata: Metadata = { title: "Ticket routing" };

export default async function AdminRoutingPage() {
  const [settings, agents, teams] = await Promise.all([
    getRoutingSettings(),
    listAgents({ status: "ACTIVE", limit: 100 }),
    listTeams({ status: "ACTIVE", limit: 100 }),
  ]);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Administration"
        title="Ticket routing"
        description="Decide where new tickets go. Rules apply to newly received tickets only; existing assignments are not changed."
      />
      <section className="panel form-panel" data-reveal>
        <RoutingForm settings={settings} agents={agents.items} teams={teams.items} />
      </section>
    </div>
  );
}
