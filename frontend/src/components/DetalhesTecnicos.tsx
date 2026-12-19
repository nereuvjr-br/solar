// src/components/DetalhesTecnicos.tsx — Medidas elétricas para o instalador
"use client";

import { Activity, Gauge, Plug, Waves, Zap } from "lucide-react";
import { StatCard } from "@/components/ui/Card";
import { GridHealth } from "@/components/GridHealth";
import { TelemetryChart } from "@/components/TelemetryChart";
import { num } from "@/lib/format";
import type { TelemetryRecord } from "@/types/telemetry";

export function DetalhesTecnicos({ d, historico }: { d: TelemetryRecord; historico: TelemetryRecord[] }) {
  const pDC = (d.p_pv1 ?? 0) + (d.p_pv2 ?? 0);
  const isGenerating = pDC > 50 || d.status_code === 2;
  const eficiencia = pDC > 200 ? (d.p_ativa_total / pDC) * 100 : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">

        {/* AC */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em]">Rede Elétrica (AC)</p>
          <div className="grid grid-cols-2 gap-3">
            <StatCard
              label="Tensão AC"
              value={isGenerating ? (d.v_l1 ?? 0).toFixed(1) : "–"}
              unit={isGenerating ? "V" : undefined}
              icon={<Plug size={16} />}
              color={!isGenerating ? "text-slate-500" : (d.v_l1 ?? 0) < 200 || (d.v_l1 ?? 0) > 253 ? "text-orange-400" : "text-emerald-400"}
              sub={!isGenerating ? "Standby" : (d.v_l1 ?? 0) < 200 ? "Sub-tensão" : (d.v_l1 ?? 0) > 253 ? "Sobre-tensão" : "Normal (230 V)"}
            />
            <StatCard label="Corrente AC" value={(d.i_l1 ?? 0).toFixed(2)} unit="A" icon={<Zap size={16} />} color="text-cyan-400" sub="Fase L1" />
            <StatCard
              label="Frequência"
              value={isGenerating ? (d.f_grid ?? 0).toFixed(2) : "–"}
              unit={isGenerating ? "Hz" : undefined}
              icon={<Waves size={16} />}
              color={!isGenerating ? "text-slate-500" : (d.f_grid ?? 0) < 59.5 || (d.f_grid ?? 0) > 60.5 ? "text-orange-400" : "text-teal-400"}
              sub={!isGenerating ? "Standby" : (d.f_grid ?? 0) < 59.5 || (d.f_grid ?? 0) > 60.5 ? "Fora do padrão" : "Padrão 60 Hz"}
            />
            <StatCard
              label="Aproveitamento"
              value={eficiencia ? num(eficiencia, 1) : "–"}
              unit={eficiencia ? "%" : undefined}
              icon={<Activity size={16} />}
              color="text-white"
              sub="Saída AC ÷ entrada das placas"
            />
          </div>
        </div>

        {/* MPPT */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] flex items-center gap-1">
              <Gauge size={11} /> Strings MPPT
            </p>
            {(() => {
              const maxP = Math.max(d.p_pv1 ?? 0, d.p_pv2 ?? 0);
              const minP = Math.min(d.p_pv1 ?? 0, d.p_pv2 ?? 0);
              const diff = maxP > 150 ? ((maxP - minP) / maxP) * 100 : 0;
              if (maxP > 500 && Math.min(d.v_pv1 ?? 0, d.v_pv2 ?? 0) < 50) {
                return (
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-yellow-500/15 text-yellow-300">
                    PV{(d.v_pv2 ?? 0) < (d.v_pv1 ?? 0) ? 2 : 1} sem placas
                  </span>
                );
              }
              return diff > 5 ? (
                <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${diff >= 40 ? "bg-red-500/20 text-red-300" : "bg-yellow-500/15 text-yellow-300"}`}>
                  {diff.toFixed(1)}% divergência
                </span>
              ) : (
                <span className="text-xs text-green-400 font-semibold">Balanceadas </span>
              );
            })()}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {([
              { label: "MPPT 1", v: d.v_pv1 ?? 0, i: d.i_pv1 ?? 0, p: d.p_pv1 ?? 0, color: "text-yellow-400", barColor: "bg-yellow-400", currColor: "text-solar-300" },
              { label: "MPPT 2", v: d.v_pv2 ?? 0, i: d.i_pv2 ?? 0, p: d.p_pv2 ?? 0, color: "text-amber-400",  barColor: "bg-amber-400",  currColor: "text-amber-300"  },
            ] as const).map((mppt) => {
              const I_MAX  = 26;
              const totalP = Math.max((d.p_pv1 ?? 0) + (d.p_pv2 ?? 0), 1);
              const pctI   = Math.min((mppt.i / I_MAX) * 100, 100);
              const pctP   = Math.min((mppt.p / totalP) * 100, 100);
              const warnI  = mppt.i >= I_MAX * 0.9;
              return (
                <div key={mppt.label} className="bg-slate-800/60 rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <p className={`text-[11px] font-black uppercase tracking-widest ${mppt.color}`}>{mppt.label}</p>
                    <span className="text-lg font-bold text-slate-100 font-mono">{mppt.p.toFixed(0)}<span className="text-xs text-slate-500 ml-0.5">W</span></span>
                  </div>
                  <div className="space-y-1">
                    <div className="h-1.5 w-full bg-slate-700 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full transition-all ${mppt.barColor}`} style={{ width: `${pctP}%` }} />
                    </div>
                    <div className="text-[10px] text-slate-600 text-right">{pctP.toFixed(0)}% do total DC</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-sm font-mono">
                    <div>
                      <p className="text-[10px] text-slate-500">Tensão</p>
                      <p className="font-bold text-slate-100">{mppt.v.toFixed(1)}<span className="text-[10px] text-slate-500 ml-0.5">V</span></p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-500">Corrente</p>
                      <p className={`font-bold ${warnI ? "text-red-400" : mppt.currColor}`}>{mppt.i.toFixed(2)}<span className="text-[10px] text-slate-500 ml-0.5">A</span></p>
                    </div>
                  </div>
                  <div className="space-y-0.5">
                    <div className="h-1.5 w-full bg-slate-700 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full transition-all ${warnI ? "bg-red-500" : mppt.barColor}`} style={{ width: `${pctI}%` }} />
                    </div>
                    <div className="flex justify-between text-[9px] text-slate-600">
                      <span>0 A</span>
                      <span className={warnI ? "text-red-400 font-bold" : "–"}>{pctI.toFixed(0)}% de 26 A</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <GridHealth data={d} />
      <TelemetryChart data={historico} />
      <p className="text-xs text-slate-400">Leitura nº {d.id} do inversor, feita às {d.timestamp?.slice(11, 19)}.</p>
    </div>
  );
}
