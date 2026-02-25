// src/app/historico/page.tsx — Histórico com gráficos (Recharts)
"use client";

import { useState, useEffect, useTransition } from "react";
import {
  AreaChart, Area, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Legend,
} from "recharts";
import { api } from "@/lib/api";
import type { TelemetryRecord, SummaryResponse } from "@/types/telemetry";
import { StatCard } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { CalendarDays, RefreshCw, Zap, Sun, Thermometer } from "lucide-react";

function toISODate(d: Date) {
  // Usa data local (não UTC) para evitar virada de dia por fuso horário
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function fmtTime(ts: string) {
  return ts?.slice(11, 16) ?? "";
}

export default function HistoricoPage() {
  const today = toISODate(new Date());

  const [start, setStart]     = useState(today);
  const [end, setEnd]         = useState(today);
  const [records, setRecords] = useState<TelemetryRecord[]>([]);
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [error, setError]     = useState<string | null>(null);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const [refreshInterval, setRefreshInterval] = useState(30000); // Default 30s
  const [isPending, startTx]  = useTransition();

  const load = () => {
    startTx(async () => {
      setError(null);
      try {
        const [hist, sum] = await Promise.allSettled([
          api.history(start, `${end} 23:59:59`, 2880),
          api.summary(start === end ? start : undefined),
        ]);
        if (hist.status === "fulfilled") setRecords(hist.value.data);
        else throw hist.reason;
        setSummary(sum.status === "fulfilled" ? sum.value : null);
        setLastUpdate(new Date());
      } catch (e) {
        setError(String(e));
      }
    });
  };

  useEffect(() => {
    load();

    // Se o período de busca inclui o dia de hoje e o intervalo é > 0, atualiza periodicamente
    const isTodayIncluded = end === today || start === today;
    if (isTodayIncluded && refreshInterval > 0) {
      const interval = setInterval(load, refreshInterval);
      return () => clearInterval(interval);
    }
  }, [start, end, refreshInterval]); // eslint-disable-line

  // Dados formatados para os gráficos
  const chartData = records.map((r) => ({
    t:       fmtTime(r.timestamp),
    p_ac:    r.p_ativa_total,
    p_pv1:   r.p_pv1,
    p_pv2:   r.p_pv2,
    v_l1:    r.v_l1,
    v_l2:    r.v_l2,
    v_l3:    r.v_l3,
    e_dia:   r.e_dia,
    temp:    r.temp_inversor,
  }));

  // Reduz os pontos para ~300 para performance no browser
  const sampled = chartData.length > 300
    ? chartData.filter((_, i) => i % Math.ceil(chartData.length / 300) === 0)
    : chartData;

  // Detecta se há dados relevantes em L2 e L3 (sistema trifásico ou bifásico)
  const hasL2 = records.some(r => r.v_l2 > 10);
  const hasL3 = records.some(r => r.v_l3 > 10);
  const isMultiphase = hasL2 || hasL3;

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">

      {/* Header + filtros */}
      <div className="flex flex-col sm:flex-row sm:items-end gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Histórico</h1>
          <p className="text-sm text-gray-400 mt-0.5">Análise de produção por período</p>
        </div>
        <div className="flex items-center gap-3 sm:ml-auto flex-wrap">
          <label className="flex items-center gap-2 text-sm text-gray-400">
            <CalendarDays size={14} />
            <input
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-solar-500"
            />
          </label>
          <span className="text-gray-600 text-sm">até</span>
          <input
            type="date"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-solar-500"
          />
          <select
            value={refreshInterval}
            onChange={(e) => setRefreshInterval(Number(e.target.value))}
            className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-solar-500"
          >
            <option value={0}>Manual</option>
            <option value={5000}>5s</option>
            <option value={10000}>10s</option>
            <option value={30000}>30s</option>
            <option value={60000}>1m</option>
            <option value={300000}>5m</option>
          </select>
          <div className="flex flex-col items-end gap-1">
            <Button onClick={load} loading={isPending} icon={<RefreshCw size={14} />}>
              Atualizar
            </Button>
            {lastUpdate && (
              <span className="text-[10px] text-gray-500 font-mono">
                Última atualização: {lastUpdate.toLocaleTimeString()}
              </span>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-950 border border-red-800 text-red-300 rounded-lg px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* Resumo do dia */}
      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <StatCard
            label="Energia do Dia"
            value={summary.kwh_dia?.toFixed(2) ?? "–"}
            unit="kWh"
            icon={<Sun size={16} />}
            color="text-solar-400"
          />
          <StatCard
            label="Pico de Potência"
            value={summary.pico_potencia_w ?? "–"}
            unit="W"
            icon={<Zap size={16} />}
            color="text-yellow-400"
          />
          <StatCard
            label="Temp. Máxima"
            value={summary.temp_maxima_c?.toFixed(1) ?? "–"}
            unit="°C"
            icon={<Thermometer size={16} />}
            color="text-orange-400"
          />
          <StatCard
            label="Leituras"
            value={summary.total_leituras ?? 0}
            sub={`${summary.primeira_leitura?.slice(11,16) ?? "–"} → ${summary.ultima_leitura?.slice(11,16) ?? "–"}`}
          />
        </div>
      )}

      {sampled.length === 0 && !isPending ? (
        <div className="text-center text-gray-500 py-16 text-sm">
          Nenhum dado encontrado para o período selecionado.
        </div>
      ) : (
        <>
          {/* Gráfico: Potência */}
          <ChartCard title="Potência (W)">
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={sampled} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id="gAC" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#f59e0b" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#1f2937" strokeDasharray="3 3" />
                <XAxis dataKey="t" tick={tick} interval="preserveStartEnd" />
                <YAxis tick={tick} width={50} />
                <Tooltip contentStyle={ttStyle} />
                <Legend />
                <Area type="monotone" dataKey="p_ac"  name="AC Total"  stroke="#f59e0b" fill="url(#gAC)" dot={false} />
                <Area type="monotone" dataKey="p_pv1" name="PV1"       stroke="#60a5fa" fill="none"       dot={false} strokeDasharray="4 2" />
                <Area type="monotone" dataKey="p_pv2" name="PV2"       stroke="#34d399" fill="none"       dot={false} strokeDasharray="4 2" />
              </AreaChart>
            </ResponsiveContainer>
          </ChartCard>

          {/* Gráfico: Tensões AC */}
          <ChartCard title={isMultiphase ? "Tensão AC por Fase (V)" : "Tensão AC (V)"}>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={sampled} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="#1f2937" strokeDasharray="3 3" />
                <XAxis dataKey="t" tick={tick} interval="preserveStartEnd" />
                <YAxis tick={tick} width={50} domain={["auto", "auto"]} />
                <Tooltip contentStyle={ttStyle} />
                <Legend />
                <Line type="monotone" dataKey="v_l1" name={isMultiphase ? "L1" : "Fase 1"} stroke="#f472b6" dot={false} />
                {hasL2 && <Line type="monotone" dataKey="v_l2" name="L2" stroke="#a78bfa" dot={false} />}
                {hasL3 && <Line type="monotone" dataKey="v_l3" name="L3" stroke="#38bdf8" dot={false} />}
              </LineChart>
            </ResponsiveContainer>
          </ChartCard>

          {/* Gráfico: Energia acumulada + Temperatura */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ChartCard title="Energia Acumulada no Dia (kWh)">
              <ResponsiveContainer width="100%" height={180}>
                <AreaChart data={sampled} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="gE" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%"  stopColor="#22c55e" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#1f2937" strokeDasharray="3 3" />
                  <XAxis dataKey="t" tick={tick} interval="preserveStartEnd" />
                  <YAxis tick={tick} width={50} />
                  <Tooltip contentStyle={ttStyle} />
                  <Area type="monotone" dataKey="e_dia" name="kWh" stroke="#22c55e" fill="url(#gE)" dot={false} />
                </AreaChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Temperatura Interna (°C)">
              <ResponsiveContainer width="100%" height={180}>
                <LineChart data={sampled} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="#1f2937" strokeDasharray="3 3" />
                  <XAxis dataKey="t" tick={tick} interval="preserveStartEnd" />
                  <YAxis tick={tick} width={40} domain={["auto", "auto"]} />
                  <Tooltip contentStyle={ttStyle} />
                  <Line type="monotone" dataKey="temp" name="°C" stroke="#fb923c" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>
        </>
      )}
    </div>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
      <p className="text-xs text-gray-400 uppercase tracking-wider mb-3">{title}</p>
      {children}
    </div>
  );
}

const tick = { fill: "#6b7280", fontSize: 11 };
const ttStyle = { background: "#111827", border: "1px solid #374151", borderRadius: 8, fontSize: 12 };
