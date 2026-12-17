import type { LucideIcon } from "lucide-react";
import { AnimatedNumber } from "@/components/animated-number";

/** KPI card used across dashboards: label, icon, animated value and hint. */
export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: number;
  hint: string;
  icon: LucideIcon;
}) {
  return (
    <article className="stat-card" data-reveal>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        <span className="stat-icon" aria-hidden="true">
          <Icon size={18} />
        </span>
      </div>
      <span className="stat-value">
        <AnimatedNumber value={value} />
      </span>
      <span className="stat-hint">{hint}</span>
    </article>
  );
}
