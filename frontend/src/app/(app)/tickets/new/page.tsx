import type { Metadata } from "next";
import Link from "next/link";
import type { CustomerResponse } from "@crm/contracts";
import { TenantRequired } from "@/components/tenant-required";
import { requireUser } from "@/lib/auth";
import { listCustomers } from "@/lib/customers";
import { CreateTicketForm } from "./create-ticket-form";

export const metadata: Metadata = {
  title: "New ticket",
};

export default async function NewTicketPage() {
  const user = await requireUser();

  if (user.role === "SUPER_ADMIN") {
    return <TenantRequired />;
  }

  // Admins create on behalf of a customer, so they need the customer list.
  let customers: CustomerResponse[] | undefined;
  if (user.role === "ADMIN") {
    customers = (await listCustomers({ limit: 100, status: "ACTIVE" })).items;
  }

  const canCreate = user.role === "CUSTOMER" || user.role === "ADMIN";

  return (
    <div className="page">
      <div>
        <Link className="small" href="/tickets">
          Back to tickets
        </Link>
      </div>

      <header className="page-header">
        <div>
          <p className="eyebrow">Support request</p>
          <h1 className="page-title">New ticket</h1>
          <p className="muted small">
            Describe the issue and the support team will take it from there.
          </p>
        </div>
      </header>

      {canCreate ? (
        customers !== undefined && customers.length === 0 ? (
          <div className="notice">
            <div>
              <strong>No active customers yet.</strong>
              <p>
                <Link href="/customers/new">Add a customer</Link> before creating a
                ticket for them.
              </p>
            </div>
          </div>
        ) : (
          <div className="panel" style={{ maxWidth: "720px" }}>
            <CreateTicketForm customers={customers} />
          </div>
        )
      ) : (
        <div className="notice">
          <div>
            <strong>Only customer and admin accounts can create tickets.</strong>
            <p>Agents work with tickets from the queue.</p>
          </div>
        </div>
      )}
    </div>
  );
}
