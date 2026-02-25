"use client";

import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Cell, Tooltip } from "recharts";
import { TelemetryRecord } from "@/types/telemetry";
import { AlertCircle } from "lucide-react";

interface StringComparatorProps {
  data: TelemetryRecord;
}

export function StringComparator({ data }: StringComparatorProps) {
  const chartData = [
    { name: "MPPT 1", value: data.p_pv1, fill: "#eab308" },
    { name: "MPPT 2", value: data.p_pv2, fill: "#eab308" },
  ];

  const maxVal = Math.max(data.p_pv1, data.p_pv2);
  const minVal = Math.min(data.p_pv1, data.p_pv2);
  const diff = maxVal > 0 ? ((maxVal - minVal) / maxVal) * 100 : 0;
  const isDivergent = diff > 20 && maxVal > 150; // Apenas se houver sol

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-sm font-medium text-slate-400 uppercase tracking-wider">
            Comparativo de Strings
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">MPPT 1 vs MPPT 2</p>
        </div>
        <div className="text-right">
          <span className={`text-xl font-bold ${isDivergent ? 'text-red-500' : 'text-slate-200'}`}>
            {diff.toFixed(1)}%
          </span>
          <p className="text-[10px] text-slate-500 uppercase tracking-tighter">Divergência</p>
        </div>
      </div>

      <div>
        <ResponsiveContainer width="100%" height={160}>
          <BarChart data={chartData} margin={{ top: 20, right: 30, left: -20, bottom: 0 }}>
            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#94a3b8' }} />
            <YAxis hide domain={[0, 'dataMax + 100']} />
            <Tooltip 
              contentStyle={{ backgroundColor: '#1e293b', border: 'none', borderRadius: '4px', textAlign: 'left' }}
              itemStyle={{ color: '#fff' }}
              cursor={{ fill: '#334155' }}
            />
            <Bar dataKey="value" radius={[4, 4, 0, 0]} label={{ position: 'top', fill: '#cbd5e1', fontSize: 10 }}>
              {chartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {isDivergent && (
        <div className="mt-4 p-3 bg-red-500/10 border border-red-500/20 rounded-lg flex items-center gap-3 animate-pulse">
          <AlertCircle className="text-red-500 shrink-0" size={20} />
          <p className="text-xs text-red-200 leading-tight">
            ALERTA: Possível sombreamento ou sujeira em uma das strings detectada.
          </p>
        </div>
      )}
    </div>
  );
}
