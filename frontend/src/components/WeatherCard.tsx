// src/components/WeatherCard.tsx — Card de clima para o dashboard
"use client";

import { useWeather, wmoIcon, wmoLabel } from "@/hooks/useWeather";
import { Droplets, Wind, Eye, Thermometer, Sun } from "lucide-react";

interface WeatherCardProps {
  lat?: number;
  lon?: number;
}

export function WeatherCard({ lat = -7.1932314, lon = -35.8829929 }: WeatherCardProps) {
  const { weather, isLoading, error } = useWeather(lat, lon);

  if (isLoading) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex items-center justify-center h-36">
        <div className="w-6 h-6 border-2 border-solar-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !weather) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex items-center gap-3">
        <Eye size={16} className="text-slate-600" />
        <span className="text-xs text-slate-600">Clima indisponível</span>
      </div>
    );
  }

  // Impacto estimado da nebulosidade na geração solar
  const solarImpact =
    weather.cloud_cover < 20  ? { label: "Excelente para geração", color: "text-green-400" }
    : weather.cloud_cover < 50 ? { label: "Boa geração esperada",   color: "text-yellow-400" }
    : weather.cloud_cover < 80 ? { label: "Geração reduzida",       color: "text-orange-400" }
    :                             { label: "Geração prejudicada",    color: "text-red-400" };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 w-full h-full flex flex-col">
      {/* Header */}
      <div className="flex items-start justify-between mb-4">
        <div>
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] mb-1">Clima Atual</p>
          <div className="flex items-center gap-2">
            <span className="text-3xl leading-none">{wmoIcon(weather.weather_code)}</span>
            <div>
              <p className="text-2xl font-black text-white font-mono leading-none">
                {weather.temperature.toFixed(1)}
                <span className="text-sm font-normal text-slate-400 ml-0.5">°C</span>
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">{wmoLabel(weather.weather_code)}</p>
            </div>
          </div>
        </div>

        {/* Irradiância solar */}
        <div className="text-right">
          <div className="flex items-center gap-1 justify-end mb-0.5">
            <Sun size={11} className="text-solar-400" />
            <span className="text-[10px] text-slate-500 uppercase tracking-wider">Irradiância</span>
          </div>
          <p className="text-lg font-bold text-solar-400 font-mono leading-none">
            {weather.solar_radiation.toFixed(0)}
            <span className="text-xs font-normal text-slate-500 ml-0.5">W/m²</span>
          </p>
          <p className={`text-[10px] mt-0.5 font-medium ${solarImpact.color}`}>
            {solarImpact.label}
          </p>
        </div>
      </div>

      {/* Métricas secundárias */}
      <div className="grid grid-cols-4 gap-2 py-3 border-t border-b border-slate-800/70 mb-4">
        <div className="text-center">
          <Thermometer size={12} className="text-slate-500 mx-auto mb-0.5" />
          <p className="text-xs font-bold text-slate-200">{weather.apparent_temp.toFixed(0)}°C</p>
          <p className="text-[9px] text-slate-600">Sensação</p>
        </div>
        <div className="text-center">
          <Droplets size={12} className="text-blue-400 mx-auto mb-0.5" />
          <p className="text-xs font-bold text-slate-200">{weather.humidity}%</p>
          <p className="text-[9px] text-slate-600">Umidade</p>
        </div>
        <div className="text-center">
          <Wind size={12} className="text-slate-500 mx-auto mb-0.5" />
          <p className="text-xs font-bold text-slate-200">{weather.wind_speed.toFixed(0)}</p>
          <p className="text-[9px] text-slate-600">km/h</p>
        </div>
        <div className="text-center">
          <span className="text-[10px] text-slate-500 block mb-0.5">☁️</span>
          <p className="text-xs font-bold text-slate-200">{weather.cloud_cover}%</p>
          <p className="text-[9px] text-slate-600">Nuvens</p>
        </div>
      </div>

      {/* Previsão próximas horas */}
      {weather.forecast.length > 0 && (
        <div>
          <p className="text-[9px] text-slate-600 uppercase tracking-widest font-bold mb-2">
            Próximas horas
          </p>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {weather.forecast.map((h) => {
              const hour = new Date(h.time).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
              return (
                <div
                  key={h.time}
                  className="flex-shrink-0 flex flex-col items-center gap-0.5 bg-slate-800/60 rounded-lg px-2 py-2 min-w-[44px]"
                >
                  <p className="text-[9px] text-slate-500 font-mono">{hour}</p>
                  <span className="text-sm leading-none">{wmoIcon(h.weather_code)}</span>
                  <p className="text-[10px] font-bold text-slate-200">{h.temp.toFixed(0)}°</p>
                  {h.precipitation > 0 && (
                    <p className="text-[9px] text-blue-400">{h.precipitation.toFixed(1)}mm</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
