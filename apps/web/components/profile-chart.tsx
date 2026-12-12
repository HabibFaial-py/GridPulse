"use client";

import { useId } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type ProfilePoint = { time: string; solar: number; demand: number };

type ProfileChartProps = {
  title: string;
  description: string;
  color: string;
  series: "solar" | "demand";
  points: ProfilePoint[];
};

export function ProfileChart({ title, description, color, series, points }: ProfileChartProps) {
  const id = useId();
  return (
    <section className="card chart-card" aria-labelledby={`${id}-title`}>
      <div className="chart-heading">
        <h2 id={`${id}-title`}><span style={{ background: color }} />{title}</h2>
        <p>{description}</p>
      </div>
      <div className="chart-plot">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <AreaChart data={points} margin={{ top: 8, right: 14, bottom: 0, left: 0 }} accessibilityLayer>
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.27} />
                <stop offset="100%" stopColor={color} stopOpacity={0.03} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="#e3e9e3" />
            <XAxis dataKey="time" ticks={["00:00", "06:00", "12:00", "18:00", "23:30"]}
              axisLine={false} tickLine={false} tickMargin={10} fontSize={11} />
            <YAxis domain={[0, "auto"]} width={56} unit={"\u00a0kW"}
              axisLine={false} tickLine={false} fontSize={11} />
            <Tooltip
              formatter={(value) => typeof value === "number" ? [`${value.toFixed(2)} kW`, title] : ""}
            />
            <Area type="linear" dataKey={series} name={title} stroke={color} strokeWidth={2.5}
              fill={`url(#${id})`} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <details className="profile-table">
        <summary>View {series} values</summary>
        <div tabIndex={0} role="region" aria-label={`${title} data table`}>
          <table>
            <thead><tr><th scope="col">Karachi time</th><th scope="col">Power (kW)</th></tr></thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.time}><th scope="row">{point.time}</th><td>{point[series].toFixed(3)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
