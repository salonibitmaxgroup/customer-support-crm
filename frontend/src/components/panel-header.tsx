import type { ReactNode } from "react";

/**
 * Shared card header: 64px navy band, green-tinted icon chip, title and an
 * optional action area (badge, link, button). Matches the Agent Dashboard.
 */
export function PanelHeader({
  title,
  id,
  icon,
  action,
}: {
  title: ReactNode;
  id?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="panel-header">
      <h2 className="panel-title" id={id}>
        {icon ? (
          <span className="panel-icon" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        {title}
      </h2>
      {action}
    </div>
  );
}
