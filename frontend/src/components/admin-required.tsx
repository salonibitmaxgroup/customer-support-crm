interface AdminRequiredProps {
  title: string;
  description: string;
}

/** Shown when a signed-in tenant user is not an admin. */
export function AdminRequired({ title, description }: AdminRequiredProps) {
  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Restricted</p>
          <h1 className="page-title">{title}</h1>
          <p className="muted small">{description}</p>
        </div>
      </header>
      <div className="notice">
        <div>
          <strong>Only company admins can manage this directory.</strong>
          <p>
            Ask an admin of your company if you need access. Agents and customers
            keep their normal ticket access.
          </p>
        </div>
      </div>
    </div>
  );
}
