"use client";

import { useMemo, useState } from "react";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { TelemetryRecord } from "@/types/telemetry";

interface TelemetryChartProps {
  data: TelemetryRecord[];
  title?: string;
}

type ViewMode = "dc_total" | "ac" | "strings";

const VIEW_OPTIONS: { id: ViewMode; label: string }[] = [
  { id: "dc_total", label: "Paineis DC" },
  { id: "ac",       label: "Saida AC"   },
  { id: "strings",  label: "Strings"    },
];

export function TelemetryChart({ data, title }: TelemetryChartProps) {
  const [view, setView] = useState<ViewMode>("dc_total");

  const chartData = useMemo(() => {
    return [...data].sort((a, b) => a.timestamp.localeCompare(b.timestamp)).map(r => ({
      time:     r.timestamp.split(" ")[1].substring(0, 5),
      power:    r.p_ativa_total,
      pv_total: r.p_pv1 + r.p_pv2,
      pv1:      r.p_pv1,
      pv2:      r.p_pv2,
    }));
  }, [data]);

  const isEmpty = data.length === 0;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-medium text-slate-400 uppercase tracking-wider">
          {title || "Producao Fotovoltaica (Hoje)"}
        </h3>
        <div className="flex gap-1 bg-slate-800 rounded-lg p-0.5">
          {VIEW_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              onClick={() => setView(opt.id)}
              className={`px-3 py-1 rounded-md text-[10px] font-bold transition-all ${
                view === opt.id
                  ? "bg-solar-500 text-slate-950"
                  : "text-slate-500 hover:text-slate-300"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {isEmpty ? (
        <div className="w-full h-[260px] flex items-center justify-center text-slate-600 text-sm">
          Aguardando dados do dia...
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={260}>
          <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
            <defs>
              <linearGradient id="gradDC" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%"  stopColor="#eab308" stopOpacity={0.35} />
                <stop offset="95%" stopColor="#eab308" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="gradAC" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%"  stopColor="#38bdf8" stopOpacity={0.35} />
                <stop offset="95%" stopColor="#38bdf8" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="gradPV1" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%"  stopColor="#facc15" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#facc15" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="gradPV2" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%"  stopColor="#fb923c" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#fb923c" stopOpacity={0} />
              </linearGradient>
            </defs>

            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" />
            <XAxis
              dataKey="time"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10, fill: "#64748b" }}
              minTickGap={30}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10, fill: "#64748b" }}
              unit="W"
            />
            <Tooltip
              contentStyle={{ backgroundColor: "#1e293b", border: "1px solid #334155", borderRadius: "8px" }}
              itemStyle={{ color: "#cbd5e1" }}
              labelStyle={{ color: "#94a3b8", marginBottom: "4px", fontSize: 11 }}
              formatter={(v: number) => [`${v.toLocaleString()} W`]}
            />

            {view === "dc_total" && (
              <Area
                type="monotone"
                dataKey="pv_total"
                name="Paineis DC"
                stroke="#eab308"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#gradDC)"
                isAnimationActive={false}
              />
            )}

            {view === "ac" && (
              <Area
                type="monotone"
                dataKey="power"
                name="Saida AC"
                stroke="#38bdf8"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#gradAC)"
                isAnimationActive={false}
              />
            )}

            {view === "strings" && (
              <>
                <Area
                  type="monotone"
                  dataKey="pv1"
                  name="MPPT 1"
                  stroke="#facc15"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#gradPV1)"
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="pv2"
                  name="MPPT 2"
                  stroke="#fb923c"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#gradPV2)"
                  isAnimationActive={false}
                />
                <Legend
                  iconType="circle"
                  iconSize={8}
                  wrapperStyle={{ fontSize: 11, color: "#94a3b8", paddingTop: 8 }}
                />
              </>
            )}
          </AreaChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
