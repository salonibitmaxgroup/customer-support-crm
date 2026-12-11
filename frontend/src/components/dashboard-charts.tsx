"use client";

import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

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
            {entry.name} <strong>{entry.value}</strong>
          </li>
        ))}
      </ul>
    </>
  );
}

export function PriorityBars({ data }: { data: ChartDatum[] }) {
  const mounted = useMounted();

  if (!mounted) {
    return <div className="chart-placeholder" aria-hidden="true" />;
  }

  return (
    <div className="chart-box" role="img" aria-label={`Priority distribution. ${summarize(data)}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 4, right: 12, bottom: 4, left: 4 }}
        >
          <XAxis type="number" hide />
          <YAxis
            type="category"
            dataKey="name"
            width={64}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#5f6b7a", fontSize: 12 }}
          />
          <Tooltip cursor={{ fill: "rgba(183, 216, 148, 0.18)" }} contentStyle={tooltipStyle} />
          <Bar dataKey="value" radius={[0, 6, 6, 0]} barSize={16}>
            {data.map((entry) => (
              <Cell key={entry.name} fill={entry.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}