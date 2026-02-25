// src/components/SunriseSunsetCard.tsx — Card de nascer/pôr do sol com countdown
"use client";

import { useSunriseSunset } from "@/hooks/useSunriseSunset";
import { Sunrise, Sunset, Clock } from "lucide-react";

interface Props {
  lat?: number;
  lon?: number;
}

function fmt(d: Date): string {
  return d.toLocaleTimeString("pt-BR", {
    hour:   "2-digit",
    minute: "2-digit",
    timeZone: "America/Recife",
  });
}

export function SunriseSunsetCard({ lat = -7.1932314, lon = -35.8829929 }: Props) {
  const { data, isLoading, error, countdown, nextLabel, nowSolar, progress } =
    useSunriseSunset(lat, lon);

  if (isLoading) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex items-center justify-center h-full min-h-[160px]">
        <div className="w-6 h-6 border-2 border-solar-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex items-center gap-3 h-full">
        <Clock size={16} className="text-slate-600" />
        <span className="text-xs text-slate-600">Horários indisponíveis</span>
      </div>
    );
  }

  const h = Math.floor(data.dayDurationMin / 60);
  const m = data.dayDurationMin % 60;
  const dayLabel = `${h}h ${m}min de dia solar`;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 w-full h-full flex flex-col gap-4">

      {/* Header */}
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em]">
          Janela Solar
        </p>
        <span
          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
            nowSolar
              ? "bg-solar-500/20 text-solar-400"
              : "bg-slate-800 text-slate-500"
          }`}
        >
          {nowSolar ? "☀️ Período ativo" : "🌙 Período noturno"}
        </span>
      </div>

      {/* Nascer / Pôr */}
      <div className="grid grid-cols-2 gap-3">
        <div className="flex items-center gap-2">
          <div className="p-1.5 bg-orange-500/10 rounded-lg">
            <Sunrise size={16} className="text-orange-400" />
          </div>
          <div>
            <p className="text-[10px] text-slate-500 uppercase tracking-wide">Nascer</p>
            <p className="text-lg font-black font-mono text-orange-300 leading-tight">
              {fmt(data.sunrise)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="p-1.5 bg-purple-500/10 rounded-lg">
            <Sunset size={16} className="text-purple-400" />
          </div>
          <div>
            <p className="text-[10px] text-slate-500 uppercase tracking-wide">Pôr</p>
            <p className="text-lg font-black font-mono text-purple-300 leading-tight">
              {fmt(data.sunset)}
            </p>
          </div>
        </div>
      </div>

      {/* Barra de progresso do dia solar */}
      <div className="space-y-1">
        <div className="relative h-2 bg-slate-800 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-1000"
            style={{
              width: `${progress}%`,
              background: nowSolar
                ? "linear-gradient(90deg, #f97316, #facc15)"
                : "transparent",
            }}
          />
          {/* Marcador da posição atual */}
          {nowSolar && (
            <div
              className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-solar-400 border-2 border-slate-900 shadow-lg shadow-solar-500/50 transition-all duration-1000"
              style={{ left: `calc(${progress}% - 6px)` }}
            />
          )}
        </div>
        <div className="flex justify-between text-[10px] text-slate-600">
          <span>{fmt(data.sunrise)}</span>
          <span className="text-slate-700">{dayLabel}</span>
          <span>{fmt(data.sunset)}</span>
        </div>
      </div>

      {/* Countdown */}
      <div className="flex items-center justify-between bg-slate-800/60 rounded-lg px-3 py-2.5 border border-slate-700/50">
        <div className="flex items-center gap-2 text-slate-400">
          <Clock size={13} />
          <span className="text-[11px] capitalize">Até o {nextLabel}</span>
        </div>
        <span className="text-sm font-black font-mono text-solar-400 tabular-nums tracking-wider">
          {countdown}
        </span>
      </div>

    </div>
  );
}
