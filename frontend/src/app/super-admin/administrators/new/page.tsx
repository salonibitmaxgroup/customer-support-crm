import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { listPlatformTenants } from "@/lib/platform";
import { CreateAdministratorForm } from "./create-administrator-form";

export const metadata: Metadata = {
  title: "New administrator",
};

export default async function NewAdministratorPage() {
  const companies = await listPlatformTenants({ limit: 100 });

  return (
    <div className="page">
      <PageHeader
        eyebrow="Administrators"
        title="Create administrator"
        description="Add a company ADMIN account to an existing tenant."
      />

      {companies.items.length === 0 ? (
        <div className="panel" data-reveal>
          <EmptyState icon="C" title="No companies yet">
            Create a company first from the{" "}
            <Link href="/super-admin/companies/new">new company</Link> page.
          </EmptyState>
        </div>
      ) : (
        <div className="panel form-panel" data-reveal>
          <CreateAdministratorForm companies={companies.items} />
        </div>
      )}
    </div>
  );
}