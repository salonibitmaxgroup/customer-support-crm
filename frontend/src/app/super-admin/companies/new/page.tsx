import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { CreateCompanyForm } from "./create-company-form";

export const metadata: Metadata = {
  title: "New company",
};

export default function NewCompanyPage() {
  return (
    <div className="page">
      <PageHeader
        eyebrow="Companies"
        title="Create company"
        description="Create a tenant workspace and, optionally, its first administrator."
      />
      <div className="panel form-panel" data-reveal>
        <CreateCompanyForm />
      </div>
    </div>
  );
}