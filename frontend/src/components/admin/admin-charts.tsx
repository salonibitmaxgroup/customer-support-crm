"use client";

import { useEffect, useState } from "react";
import type { TimeSeriesPoint } from "@crm/contracts";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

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

function shortDate(value: string): string {
  return value.slice(5);
}

export function VolumeTrendChart({ data }: { data: TimeSeriesPoint[] }) {
  const mounted = useMounted();
  if (!mounted) return <div className="chart-placeholder" aria-hidden="true" />;
  return (
    <div className="chart-box chart-box--wide" role="img" aria-label="Ticket volume trend">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
          <defs>
            <linearGradient id="volumeFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#b7d894" stopOpacity={0.55} />
              <stop offset="100%" stopColor="#b7d894" stopOpacity={0.04} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#eef1ea" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={shortDate}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#737b89", fontSize: 11 }}
            minTickGap={24}
          />
          <YAxis
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#737b89", fontSize: 11 }}
          />
          <Tooltip contentStyle={tooltipStyle} labelFormatter={(value) => `Date ${value}`} />
          <Area type="monotone" dataKey="count" name="Tickets" stroke="#36415a" strokeWidth={2} fill="url(#volumeFill)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
