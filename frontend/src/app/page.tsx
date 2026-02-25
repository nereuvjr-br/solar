// src/app/page.tsx  Dashboard principal (layout único, sem tabs)
"use client";

import useSWR from "swr";
import { useSolarTelemetry } from "@/hooks/useSolarTelemetry";
import { StatCard } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { STATUS_LABEL } from "@/types/telemetry";
import { EnergyFlow } from "@/components/EnergyFlow";
import { GridHealth } from "@/components/GridHealth";
import { TelemetryChart } from "@/components/TelemetryChart";
import { api } from "@/lib/api";
import {
  Zap, Thermometer, Sun, Battery, Moon, Clock, LayoutGrid, RefreshCw,
  Gauge, Activity, Waves, Plug, TrendingUp, BarChart3, CalendarDays,
  Award, Cpu,
} from "lucide-react";
import { useAlerts } from "@/hooks/useAlerts";
import { AlertPanel } from "@/components/AlertPanel";
import { WeatherCard } from "@/components/WeatherCard";
import { SunriseSunsetCard } from "@/components/SunriseSunsetCard";
import { useSunriseSunset } from "@/hooks/useSunriseSunset";

function SectionLabel({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex items-center gap-2 mb-3">
      <span className="text-slate-500">{icon}</span>
      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em]">{label}</p>
      <div className="flex-1 h-px bg-slate-800" />
    </div>
  );
}

export default function DashboardPage() {
  const { data: wsData, status } = useSolarTelemetry();

  const { data: currentData, isLoading } = useSWR(
    "current",
    () => api.current(),
    { refreshInterval: 30000, revalidateOnFocus: true }
  );

  const { data: historyData } = useSWR(
    "history-today",
    () => api.history(undefined, undefined, 1440),
    { refreshInterval: 60000, revalidateOnFocus: false }
  );

  const { data: monthlyAvg } = useSWR(
    "monthly-avg",
    () => api.monthlyAvg(),
    { refreshInterval: 3600000, revalidateOnFocus: false }
  );

  const { data: fullHistory } = useSWR(
    "history-full",
    () => api.history(undefined, undefined, 10000),
    { refreshInterval: 3600000, revalidateOnFocus: false }
  );

  const d = wsData ?? currentData ?? null;
  const isGenerating      = d ? ((d.p_pv1 ?? 0) + (d.p_pv2 ?? 0)) > 50 || d.status_code === 2 : false;
  const isInverterOffline = d ? (d.status_code === 0 || (d.delta_s ?? 0) > 900) : false;
  const { nowSolar, solarLoading } = useSunriseSunset();
  const alerts = useAlerts(d, nowSolar, !solarLoading);

  const wsVariant =
    status === "online"       ? "green"
    : status === "mock"       ? "purple"
    : status === "connecting" ? "yellow"
    : "red";

  const invVariant =
    !d                                    ? "red"
    : d.status_code === 2                 ? "green"
    : [0, 1, 4].includes(d.status_code)  ? "yellow"
    : "red";

  const avg        = monthlyAvg?.avg_kwh_per_month;
  const avgDay     = monthlyAvg?.avg_kwh_per_day;
  const totalKwh   = monthlyAvg?.total_kwh;
  const days       = monthlyAvg?.days_counted ?? 0;
  const detail     = monthlyAvg?.months_detail ?? {};
  const monthVals  = Object.values(detail) as number[];
  const bestMonth  = monthVals.length ? Math.max(...monthVals) : null;
  const bestMonthKey = bestMonth !== null
    ? Object.entries(detail).find(([, v]) => v === bestMonth)?.[0] : null;

  const dowTotals: number[] = [0,0,0,0,0,0,0];
  const dowCounts: number[] = [0,0,0,0,0,0,0];
  const dayData: Record<string, number> = {};
  if (fullHistory?.data) {
    for (const r of fullHistory.data) {
      const dt = r.timestamp?.slice(0, 10);
      if (!dt || r.e_dia <= 0) continue;
      if (!dayData[dt] || r.e_dia > dayData[dt]) dayData[dt] = r.e_dia;
    }
    for (const [dt, kwh] of Object.entries(dayData)) {
      const dow = new Date(dt + "T12:00:00").getDay();
      dowTotals[dow] += kwh;
      dowCounts[dow]++;
    }
  }
  const DOW_LABELS = ["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"];
  const dowAvgs    = dowTotals.map((t, i) => dowCounts[i] > 0 ? t / dowCounts[i] : null);
  const maxDowAvg  = Math.max(...dowAvgs.filter((v): v is number => v !== null), 1);
  const sortedDays = Object.entries(dayData)
    .filter(([dt]) => dt < (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; })())
    .sort(([a], [b]) => a.localeCompare(b));
  const maxDayKwh    = Math.max(...sortedDays.map(([, v]) => v), 1);
  const monthEntries = Object.entries(detail).sort(([a], [b]) => a.localeCompare(b));
  const maxMonthKwh  = Math.max(...monthEntries.map(([, v]) => v as number), 1);

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-[1600px] mx-auto bg-slate-950 min-h-screen text-slate-100">

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-0.5">
            <LayoutGrid className="text-solar-500" size={22} />
            <h1 className="text-xl font-black uppercase tracking-tighter">
              SolarBridge <span className="text-solar-500">Live</span>
            </h1>
          </div>
          <p className="text-xs text-slate-500 font-medium">Monitoramento Inteligente  Deye SUN-10K</p>
        </div>
        <div className="flex items-center gap-2 bg-slate-900/60 px-3 py-2 rounded-xl border border-slate-800">
          <Badge
            label={
              status === "mock"       ? "SIMULAÇÃO"   :
              status === "online"     ? "WS Ativo"    :
              status === "connecting" ? "Conectando" : "WS Offline"
            }
            variant={wsVariant}
            pulse={status === "online" || status === "mock"}
          />
          {d && (
            <Badge
              label={STATUS_LABEL[d.status_code] ?? "Desconhecido"}
              variant={invVariant}
              pulse={d.status_code === 1}
            />
          )}
          {d && (
            <span className="text-[10px] text-slate-500 font-mono pl-1 tabular-nums">
              {d.timestamp?.slice(11, 16)}
            </span>
          )}
        </div>
      </div>

      {/* Loading */}
      {!d && isLoading && (
        <div className="flex flex-col items-center justify-center min-h-[60vh] text-slate-500">
          <div className="w-12 h-12 border-4 border-solar-500 border-t-transparent rounded-full animate-spin mb-4" />
          <p className="text-sm font-medium tracking-widest uppercase">Carregando dados...</p>
        </div>
      )}

      {/* Sem dados */}
      {!d && !isLoading && (
        <div className="flex flex-col items-center justify-center min-h-[60vh] text-slate-500 gap-4">
          <RefreshCw size={40} className="text-slate-700" />
          <p className="text-sm font-medium tracking-widest uppercase">Sem dados disponíveis</p>
          <p className="text-xs text-slate-600">Verifique se a API e o coletor estão em execução.</p>
        </div>
      )}

      {d && (
        <>
          {/* 1. Alertas */}
          <AlertPanel alerts={alerts} />

          {/* 2. Fluxo de Energia */}
          <section>
            <SectionLabel icon={<Zap size={13} />} label="Fluxo de Energia" />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              <div className="lg:col-span-5 flex"><EnergyFlow data={d} /></div>
              <div className="lg:col-span-2 flex"><GridHealth data={d} /></div>
              <div className="lg:col-span-2 flex"><WeatherCard /></div>
              <div className="lg:col-span-3 flex"><SunriseSunsetCard /></div>
            </div>
          </section>

          {/* 3. Status e Produção */}
          <section>
            <SectionLabel icon={<Gauge size={13} />} label="Status e Produção" />
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">

              {/* Status Inversor */}
              {(() => {
                const sc = d.status_code ?? -1;
                const cfg: Record<number, { label: string; desc: string; dot: string; ring: string; text: string }> = {
                  0: { label: "Standby",     desc: "Sem radiação solar",    dot: "bg-yellow-400", ring: "border-yellow-700/40", text: "text-yellow-400" },
                  1: { label: "Verificando", desc: "Conectando à rede AC",  dot: "bg-blue-400",   ring: "border-blue-700/40",   text: "text-blue-400"   },
                  2: { label: "Online",      desc: "Gerando e injetando",   dot: "bg-green-400",  ring: "border-green-700/40",  text: "text-green-400"  },
                  3: { label: "Falha",       desc: "Verifique o inversor",  dot: "bg-red-400",    ring: "border-red-700/40",    text: "text-red-400"    },
                  4: { label: "Atualizando", desc: "Firmware em progresso", dot: "bg-purple-400", ring: "border-purple-700/40", text: "text-purple-400" },
                };
                const c = cfg[sc] ?? { label: "Desconhecido", desc: "Sem dados", dot: "bg-slate-500", ring: "border-slate-700", text: "text-slate-400" };
                return (
                  <div className={`bg-slate-900 border ${c.ring} rounded-xl p-4 flex flex-col gap-2`}>
                    <div className="flex items-center justify-between text-slate-500 text-[10px] uppercase tracking-wider">
                      <span className="flex items-center gap-1"><Cpu size={11} /> Inversor</span>
                      <div className={`w-2 h-2 rounded-full ${c.dot} ${sc === 2 || sc === 1 ? "animate-pulse" : ""}`} />
                    </div>
                    <div className={`text-2xl font-bold ${c.text}`}>{c.label}</div>
                    <div className="text-[10px] text-slate-600">{c.desc}</div>
                    <div className="text-[10px] text-slate-700 font-mono">Código: {sc >= 0 ? sc : ""}</div>
                  </div>
                );
              })()}

              {/* Geração Painéis */}
              {(() => {
                const P_MAX    = 10000;
                const p        = (d.p_pv1 ?? 0) + (d.p_pv2 ?? 0);
                const pct      = Math.min((p / P_MAX) * 100, 100);
                const barColor  = pct >= 95 ? "bg-red-500"    : pct >= 80 ? "bg-orange-400" : "bg-solar-400";
                const textColor = pct >= 95 ? "text-red-400"  : pct >= 80 ? "text-orange-400" : "text-solar-400";
                const genLabel  = pct >= 95 ? "Cap. máxima"   : pct >= 80 ? "Alta geração"  : pct >= 40 ? "Normal" : pct > 0 ? "Baixa" : "Standby";
                return (
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col gap-1">
                    <div className="text-slate-500 text-[10px] uppercase tracking-wider flex items-center gap-1">
                      <Zap size={11} /> Painéis DC
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className={`text-2xl font-bold ${p > 0 ? textColor : "text-slate-500"}`}>
                        {p > 0 ? `${pct.toFixed(1)}%` : ""}
                      </span>
                      {p > 0 && (
                        <span className="text-sm font-semibold text-slate-400">
                          {p >= 1000 ? `${(p / 1000).toFixed(2)} kW` : `${p.toLocaleString()} W`}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 space-y-1">
                      <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full transition-all duration-700 ${barColor}`} style={{ width: `${pct}%` }} />
                      </div>
                      <div className="flex justify-between text-[10px]">
                        <span className={p > 0 ? "text-slate-500" : "text-slate-600"}>{genLabel}</span>
                        <span className="text-slate-700">10 kW</span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <StatCard label="Rendimento Dia" value={d.e_dia?.toFixed(2) ?? ""} unit="kWh" icon={<Sun size={18} />} color="text-solar-400" sub="Energia Acumulada" />
              <StatCard label="Total Gerado" value={d.e_total?.toFixed(0) ?? ""} unit="kWh" icon={<Battery size={18} />} color="text-blue-400" sub="Histórico Vitalício" />
              <StatCard
                label="Temperatura"
                value={d.temp_inversor?.toFixed(1) ?? ""}
                unit="°C"
                icon={<Thermometer size={18} />}
                color={(d.temp_inversor ?? 0) > 55 ? "text-orange-500" : "text-green-500"}
                sub={(d.temp_inversor ?? 0) > 55 ? "Temperatura Alta!" : "Normal"}
              />

              {/* Média Mensal */}
              {(() => {
                const noData = avg === null || avg === undefined;
                return (
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col gap-1">
                    <div className="text-slate-500 text-[10px] uppercase tracking-wider flex items-center gap-1">
                      <TrendingUp size={11} /> Média Mensal
                    </div>
                    <div className={`text-2xl font-bold ${noData ? "text-slate-500" : "text-emerald-400"}`}>
                      {noData ? "" : avg!.toFixed(1)}
                      {!noData && <span className="text-sm font-normal text-slate-400 ml-1">kWh</span>}
                    </div>
                    <div className="text-[10px] text-slate-600 mt-0.5">
                      {noData
                        ? (monthlyAvg?.note ?? "Calculando...")
                        : monthlyAvg?.method === "e_total"
                        ? `Estimativa  ${days} dias`
                        : `~${avgDay?.toFixed(2)} kWh/dia  ${days} dias`}
                    </div>
                    {!noData && monthlyAvg?.last_day && (
                      <div className="text-[10px] text-slate-700">
                        Até {new Date(monthlyAvg.last_day + "T00:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </section>

          {/* 4. Elétrico */}
          <section>
            <SectionLabel icon={<Activity size={13} />} label="Elétrico" />
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">

              {/* AC */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em]">Rede Elétrica (AC)</p>
                <div className="grid grid-cols-2 gap-3">
                  <StatCard
                    label="Tensão AC"
                    value={isGenerating ? (d.v_l1 ?? 0).toFixed(1) : ""}
                    unit={isGenerating ? "V" : undefined}
                    icon={<Plug size={16} />}
                    color={!isGenerating ? "text-slate-500" : (d.v_l1 ?? 0) < 200 || (d.v_l1 ?? 0) > 253 ? "text-orange-400" : "text-emerald-400"}
                    sub={!isGenerating ? "Standby" : (d.v_l1 ?? 0) < 200 ? "Sub-tensão" : (d.v_l1 ?? 0) > 253 ? "Sobre-tensão" : "Normal (230 V)"}
                  />
                  <StatCard label="Corrente AC" value={(d.i_l1 ?? 0).toFixed(2)} unit="A" icon={<Zap size={16} />} color="text-cyan-400" sub="Fase L1" />
                  <StatCard
                    label="Frequência"
                    value={isGenerating ? (d.f_grid ?? 0).toFixed(2) : ""}
                    unit={isGenerating ? "Hz" : undefined}
                    icon={<Waves size={16} />}
                    color={!isGenerating ? "text-slate-500" : (d.f_grid ?? 0) < 59.5 || (d.f_grid ?? 0) > 60.5 ? "text-orange-400" : "text-teal-400"}
                    sub={!isGenerating ? "Standby" : (d.f_grid ?? 0) < 59.5 || (d.f_grid ?? 0) > 60.5 ? "Fora do padrão" : "Padrão 60 Hz"}
                  />
                  <StatCard
                    label="Fator Potência"
                    value={isGenerating ? (d.fator_potencia ?? 0).toFixed(2) : ""}
                    icon={<Activity size={16} />}
                    color={!isGenerating ? "text-slate-500" : (d.fator_potencia ?? 0) >= 0.95 ? "text-green-400" : (d.fator_potencia ?? 0) >= 0.85 ? "text-yellow-400" : "text-red-400"}
                    sub={!isGenerating ? "Standby" : (d.fator_potencia ?? 0) >= 0.95 ? "Excelente" : (d.fator_potencia ?? 0) >= 0.85 ? "Aceitável" : "Baixo"}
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
                            <span className={warnI ? "text-red-400 font-bold" : ""}>{pctI.toFixed(0)}% de 26 A</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* 5. Gráfico */}
          <section>
            <SectionLabel icon={<BarChart3 size={13} />} label="Produção de Hoje" />
            <TelemetryChart data={historyData?.data ?? []} />
          </section>

          {/* 6. Banner Standby */}
          {isInverterOffline && (
            <div className="p-5 bg-slate-900/80 border border-blue-500/20 rounded-2xl flex flex-col md:flex-row items-center gap-5">
              <div className="p-4 bg-blue-500/10 rounded-full text-blue-400 shrink-0">
                <Moon size={36} className="animate-pulse" />
              </div>
              <div>
                <h4 className="text-base font-bold text-slate-100 mb-1 uppercase tracking-tighter">Inversor em Standby</h4>
                <p className="text-sm text-slate-400 max-w-lg">Sem geração detectada. Retomará automaticamente ao detectar radiação solar.</p>
              </div>
              <div className="md:ml-auto text-right shrink-0">
                <span className="text-[10px] text-slate-500 uppercase font-bold tracking-widest block mb-1">Última Leitura</span>
                <div className="flex items-center gap-2 justify-end text-slate-300 font-mono">
                  <Clock size={13} />
                  {d.timestamp?.slice(11, 16) ?? ""}
                </div>
              </div>
            </div>
          )}

          {/* 7. Estatísticas */}
          <section>
            <SectionLabel icon={<BarChart3 size={13} />} label="Estatísticas" />

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col gap-1">
                <div className="text-[10px] text-slate-500 uppercase tracking-wider flex items-center gap-1.5"><TrendingUp size={11} /> Média Mensal</div>
                <div className="text-2xl font-bold text-emerald-400">{avg != null ? avg.toFixed(1) : ""}<span className="text-sm font-normal text-slate-500 ml-1">kWh</span></div>
                <div className="text-[10px] text-slate-600">{avgDay != null ? `~${avgDay.toFixed(2)} kWh/dia  ${days} dias` : monthlyAvg?.note ?? ""}</div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col gap-1">
                <div className="text-[10px] text-slate-500 uppercase tracking-wider flex items-center gap-1.5"><Sun size={11} /> Total Gerado</div>
                <div className="text-2xl font-bold text-solar-400">{totalKwh != null ? totalKwh.toFixed(1) : ""}<span className="text-sm font-normal text-slate-500 ml-1">kWh</span></div>
                <div className="text-[10px] text-slate-600">{days} dias com geração</div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col gap-1">
                <div className="text-[10px] text-slate-500 uppercase tracking-wider flex items-center gap-1.5"><Award size={11} /> Melhor Mês</div>
                <div className="text-2xl font-bold text-blue-400">{bestMonth != null ? bestMonth.toFixed(1) : ""}<span className="text-sm font-normal text-slate-500 ml-1">kWh</span></div>
                <div className="text-[10px] text-slate-600">{bestMonthKey ? new Date(bestMonthKey + "-15").toLocaleDateString("pt-BR", { month: "long", year: "numeric" }) : ""}</div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col gap-1">
                <div className="text-[10px] text-slate-500 uppercase tracking-wider flex items-center gap-1.5"><CalendarDays size={11} /> Operando há</div>
                {(() => {
                  const start    = monthlyAvg?.start_date;
                  const diffDays = start ? Math.floor((Date.now() - new Date(start + "T00:00:00").getTime()) / 86400000) : null;
                  return (
                    <>
                      <div className="text-2xl font-bold text-violet-400">{diffDays ?? ""}<span className="text-sm font-normal text-slate-500 ml-1">dias</span></div>
                      <div className="text-[10px] text-slate-600">{start ? `desde ${new Date(start + "T00:00:00").toLocaleDateString("pt-BR")}` : ""}</div>
                    </>
                  );
                })()}
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {monthEntries.length > 0 && (
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                  <div className="flex items-center gap-2 mb-4">
                    <BarChart3 size={13} className="text-solar-400" />
                    <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Geração por Mês</h3>
                  </div>
                  <div className="flex items-end gap-2 overflow-x-auto pb-1">
                    {monthEntries.map(([ym, kwh]) => {
                      const pct    = ((kwh as number) / maxMonthKwh) * 100;
                      const isLast = ym === monthEntries[monthEntries.length - 1][0];
                      const isBest = (kwh as number) === bestMonth;
                      const label  = new Date(ym + "-15").toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });
                      return (
                        <div key={ym} className="flex flex-col items-center gap-1 min-w-[52px] flex-1">
                          <span className="text-[10px] font-bold text-slate-300">{(kwh as number).toFixed(0)}</span>
                          <div className="w-full bg-slate-800 rounded-t-sm" style={{ height: "100px" }}>
                            <div className={`w-full rounded-t-sm transition-all duration-700 ${isLast ? "bg-solar-400/60" : isBest ? "bg-emerald-400" : "bg-solar-500"}`} style={{ height: `${pct}%`, marginTop: `${100 - pct}%` }} />
                          </div>
                          <span className="text-[10px] text-slate-500 text-center">{label}</span>
                          {isLast && <span className="text-[9px] text-slate-600">parcial</span>}
                          {isBest && !isLast && <span className="text-[9px] text-emerald-500 font-bold"> melhor</span>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {dowAvgs.some((v) => v !== null) && (
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                  <div className="flex items-center gap-2 mb-4">
                    <CalendarDays size={13} className="text-blue-400" />
                    <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Média por Dia da Semana</h3>
                    <span className="text-[10px] text-slate-600 ml-auto">kWh/dia</span>
                  </div>
                  <div className="flex items-end gap-3">
                    {DOW_LABELS.map((label, i) => {
                      const val = dowAvgs[i];
                      const pct = val != null ? (val / maxDowAvg) * 100 : 0;
                      const isWeekend = i === 0 || i === 6;
                      return (
                        <div key={label} className="flex flex-col items-center gap-1 flex-1">
                          <span className="text-[10px] font-semibold text-slate-300">{val != null ? val.toFixed(1) : ""}</span>
                          <div className="w-full bg-slate-800 rounded-t-sm" style={{ height: "80px" }}>
                            <div className={`w-full rounded-t-sm transition-all duration-700 ${isWeekend ? "bg-blue-500/70" : "bg-blue-400"}`} style={{ height: `${pct}%`, marginTop: `${100 - pct}%` }} />
                          </div>
                          <span className={`text-[10px] ${isWeekend ? "text-blue-400" : "text-slate-500"}`}>{label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {sortedDays.length > 0 && (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 mt-4">
                <div className="flex items-center gap-2 mb-4">
                  <CalendarDays size={13} className="text-violet-400" />
                  <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Heatmap de Geração  Últimos 90 Dias</h3>
                </div>
                <div className="flex flex-wrap gap-1">
                  {sortedDays.slice(-90).map(([dt, kwh]) => {
                    const pct = kwh / maxDayKwh;
                    const bg  = pct > 0.8 ? "bg-emerald-400" : pct > 0.6 ? "bg-emerald-500" : pct > 0.4 ? "bg-emerald-600" : pct > 0.2 ? "bg-emerald-700" : "bg-emerald-900";
                    const lbl = new Date(dt + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
                    return (
                      <div key={dt} title={`${lbl}: ${kwh.toFixed(2)} kWh`} className={`w-5 h-5 rounded-sm ${bg} cursor-default hover:opacity-80 transition-opacity`} />
                    );
                  })}
                </div>
                <div className="flex items-center gap-2 mt-3 text-[10px] text-slate-600">
                  <span>Menos</span>
                  {["bg-emerald-900","bg-emerald-700","bg-emerald-600","bg-emerald-500","bg-emerald-400"].map((c) => (
                    <div key={c} className={`w-3.5 h-3.5 rounded-sm ${c}`} />
                  ))}
                  <span>Mais</span>
                </div>
              </div>
            )}
          </section>

          {/* Rodapé */}
          <div className="flex items-center justify-between border-t border-slate-900 pt-4 px-1">
            <span className="text-[10px] uppercase font-bold text-slate-700 tracking-[0.2em]">SolarBridge © 2026</span>
            <div className="flex gap-4 items-center">
              {status === "mock" && <span className="text-[10px] font-black text-purple-500 uppercase tracking-widest">Modo Simulação</span>}
              <span className="text-[10px] text-slate-600 font-mono tabular-nums">
                ID #{d.id}  {wsData ? "WS" : "REST"}  {d.delta_s ?? "?"}s atrás
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
