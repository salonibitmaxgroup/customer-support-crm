import type { ReactNode } from "react";
import { CalendarDays } from "lucide-react";

interface DashboardHeroProps {
  eyebrow?: string;
  greeting: string;
  title: string;
  subtitle: ReactNode;
  date?: string;
  actions?: ReactNode;
  className?: string;
}

/**
 * Shared dashboard hero. Every role dashboard uses this component so the
 * greeting, title hierarchy, spacing and responsive behavior stay consistent.
 * The date is passed as a formatted string from the server to keep the first
 * client render identical to the server HTML.
 */
export function DashboardHero({
  eyebrow,
  greeting,
  title,
  subtitle,
  date,
  actions,
  className,
}: DashboardHeroProps) {
  const heroClassName = className ? `dashboard-hero ${className}` : "dashboard-hero";

  return (
    <section className={heroClassName} data-reveal>
      <div className="dashboard-hero-copy">
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <p className="dashboard-hero-greeting">{greeting}</p>
        <h1 className="page-title">{title}</h1>
        <p className="muted small">{subtitle}</p>
      </div>
      {date || actions ? (
        <div className="dashboard-hero-side">
          {date ? (
            <span className="dashboard-hero-date">
              <CalendarDays size={14} aria-hidden="true" />
              {date}
            </span>
          ) : null}
          {actions ? <div className="hero-actions">{actions}</div> : null}
        </div>
      ) : null}
    </section>
  );
}
