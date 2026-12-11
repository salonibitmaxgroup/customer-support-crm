import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { CreateUserForm } from "@/components/admin/user-forms";

export const metadata: Metadata = { title: "Create user" };

export default function NewAdminUserPage() {
  return (
    <div className="page">
      <PageHeader eyebrow="Users" title="Create user" description="Add an admin, agent or customer to your company." />
      <section className="panel form-panel" data-reveal>
        <CreateUserForm />
      </section>
    </div>
  );
}
