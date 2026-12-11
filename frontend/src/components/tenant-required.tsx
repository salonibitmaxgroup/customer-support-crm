export function TenantRequired() {
  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Tenant workspace</p>
          <h1 className="page-title">Tenant access required</h1>
        </div>
      </header>
      <div className="notice">
        <div>
          <strong>Super Admin accounts are not part of a tenant workspace.</strong>
          <p>
            Ticket pages need a tenant Admin, Agent or Customer account. Sign in
            with a tenant account to continue.
          </p>
        </div>
      </div>
    </div>
  );
}
