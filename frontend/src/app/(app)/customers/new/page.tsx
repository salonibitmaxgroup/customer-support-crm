import type { Metadata } from "next";
import Link from "next/link";
import { AdminRequired } from "@/components/admin-required";
import { TenantRequired } from "@/components/tenant-required";
import { requireUser } from "@/lib/auth";
import { CreateCustomerForm } from "./create-customer-form";

export const metadata: Metadata = {
  title: "New customer",
};

export default async function NewCustomerPage() {
  const user = await requireUser();

  if (user.role === "SUPER_ADMIN") {
    return <TenantRequired />;
  }
  if (user.role !== "ADMIN") {
    return (
      <AdminRequired
        title="Customers"
        description="Customer accounts, contact details and ticket history."
      />
    );
  }

  return (
    <div className="page">
      <div>
        <Link className="small" href="/customers">
          Back to customers
        </Link>
      </div>

      <header className="page-header">
        <div>
          <p className="eyebrow">Directory</p>
          <h1 className="page-title">New customer</h1>
          <p className="muted small">
            The customer can sign in with this email and password.
          </p>
        </div>
      </header>

      <div className="panel" style={{ maxWidth: "720px" }}>
        <CreateCustomerForm />
      </div>
    </div>
  );
}
