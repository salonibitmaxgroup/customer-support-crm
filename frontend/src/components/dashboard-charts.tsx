"use client";

import { useEffect, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

export interface ChartDatum {
  name: string;
  value: number;
  color: string;
}

const tooltipStyle = {
  borderRadius: 10,
  border: "1px solid #e3e8dc",
  boxShadow: "0 12px 30px -12px rgba(32,39,52,0.35)",
  fontSize: 12,
  padding: "8px 10px",
} as const;

function useMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

function summarize(data: ChartDatum[]): string {
  return data.map((entry) => `${entry.name}: ${entry.value}`).join(", ");
}

export function StatusDonut({ data, total }: { data: ChartDatum[]; total: number }) {
  const mounted = useMounted();

  if (!mounted) {
    return <div className="chart-placeholder" aria-hidden="true" />;
  }

  return (
    <>
      <div className="chart-box" role="img" aria-label={`Status distribution. ${summarize(data)}`}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius={62}
              outerRadius={88}
              paddingAngle={3}
              stroke="none"
            >
              {data.map((entry) => (
                <Cell key={entry.name} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} />
          </PieChart>
        </ResponsiveContainer>
        <div className="chart-center" aria-hidden="true">
          <strong>{total}</strong>
          <span>tickets</span>
        </div>
      </div>
      <ul className="chart-legend">
        {data.map((entry) => (
          <li className="chart-legend-item" key={entry.name}>
            <span
              className="chart-legend-dot"
              style={{ background: entry.color }}
              aria-hidden="true"
            />
            <span className="chart-legend-label">{entry.name}</span>
            <strong>{entry.value}</strong>
          </li>
        ))}
      </ul>
    </>
  );
}

export function PriorityBars({ data }: { data: ChartDatum[] }) {
  // Guard against division by zero when every priority has no tickets.
  const max = Math.max(1, ...data.map((entry) => entry.value));

  return (
    <ul
      className="priority-list"
      role="img"
      aria-label={`Priority distribution. ${summarize(data)}`}
    >
      {data.map((entry, index) => (
        <li className="priority-row" key={entry.name}>
          <span className="priority-name">{entry.name}</span>
          <span className="priority-track">
            <span
              className="priority-fill"
              style={{
                width: `${Math.round((entry.value / max) * 100)}%`,
                background: entry.color,
                animationDelay: `${index * 70}ms`,
              }}
            />
          </span>
          <span className="priority-value">{entry.value}</span>
        </li>
      ))}
    </ul>
  );
}
