import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AdminRequired } from "@/components/admin-required";
import { UserStatusBadge } from "@/components/badges";
import { TenantRequired } from "@/components/tenant-required";
import { ApiError } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { getCustomer } from "@/lib/customers";
import { formatDateTime } from "@/lib/format";
import { DeactivateCustomerForm, EditCustomerForm } from "./edit-customer-form";

export const metadata: Metadata = {
  title: "Customer",
};

interface CustomerDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function CustomerDetailPage({ params }: CustomerDetailPageProps) {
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

  const { id } = await params;
  const customer = await getCustomer(id).catch((error: unknown) => {
    if (error instanceof ApiError && error.statusCode === 404) notFound();
    throw error;
  });

  return (
    <div className="page">
      <div data-reveal>
        <Link className="back-link" href="/customers">
          <ArrowLeft size={14} aria-hidden="true" /> Back to customers
        </Link>
      </div>

      <header className="detail-header" data-reveal>
        <p className="eyebrow">Customer</p>
        <h1 className="detail-title">{customer.name}</h1>
        <div className="detail-badges">
          <UserStatusBadge status={customer.status} />
          <span className="badge badge--neutral">{customer.email}</span>
        </div>
      </header>

      <div className="detail-layout">
        <div className="stack">
          <section className="panel" aria-labelledby="edit-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="edit-title">
                Customer details
              </h2>
            </div>
            <EditCustomerForm customer={customer} />
          </section>
        </div>

        <div className="stack">
          <section className="panel" aria-labelledby="meta-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="meta-title">
                Details
              </h2>
            </div>
            <dl className="meta-list">
              <div className="meta-item">
                <dt className="meta-label">Customer id</dt>
                <dd className="meta-value mono">{customer.id}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Email</dt>
                <dd className="meta-value">{customer.email}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Status</dt>
                <dd className="meta-value">
                  <UserStatusBadge status={customer.status} />
                </dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Created</dt>
                <dd className="meta-value">{formatDateTime(customer.createdAt)}</dd>
              </div>
              <div className="meta-item">
                <dt className="meta-label">Updated</dt>
                <dd className="meta-value">{formatDateTime(customer.updatedAt)}</dd>
              </div>
            </dl>
          </section>

          <section className="panel" aria-labelledby="danger-title" data-reveal>
            <div className="panel-header">
              <h2 className="panel-title" id="danger-title">
                Deactivate
              </h2>
            </div>
            <DeactivateCustomerForm customer={customer} />
          </section>
        </div>
      </div>
    </div>
  );
}