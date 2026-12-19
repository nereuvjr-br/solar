// src/components/WeatherCard.tsx — Tempo e horário do sol, com o efeito na geração
"use client";

import { Sunrise, Sunset } from "lucide-react";
import { useWeather, wmoIcon, wmoLabel } from "@/hooks/useWeather";
import { useSunriseSunset } from "@/hooks/useSunriseSunset";
import { Painel } from "@/components/charts";
import { horaLocal, num } from "@/lib/format";

// Coordenadas da usina
const LAT = -7.1932314;
const LON = -35.8829929;

export function WeatherCard() {
  const { weather: w, isLoading } = useWeather(LAT, LON);
  const { data: sol } = useSunriseSunset(LAT, LON);

  const efeito = !w ? null
    : !w.is_day            ? "É noite: a geração volta ao amanhecer."
    : w.weather_code >= 61 ? "Com chuva, a geração cai bastante."
    : w.weather_code >= 45 ? "Tempo instável: a geração pode oscilar."
    : w.cloud_cover < 20   ? "Céu limpo: ótimo para gerar energia."
    : w.cloud_cover < 50   ? "Poucas nuvens: bom para gerar energia."
    : w.cloud_cover < 80   ? "Muitas nuvens: a geração cai um pouco."
    :                        "Céu fechado: hoje a geração tende a ser baixa.";

  return (
    <Painel titulo="Como está o tempo na usina">
      {!w ? (
        <p className="text-sm text-slate-400">{isLoading ? "Carregando a previsão…" : "Previsão do tempo indisponível agora."}</p>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <span className="text-4xl leading-none" aria-hidden>{wmoIcon(w.weather_code)}</span>
            <div>
              <p className="text-xl font-bold text-white">{num(w.temperature)} °C, {wmoLabel(w.weather_code).toLowerCase()}</p>
              <p className="text-sm text-slate-300">{efeito}</p>
            </div>
          </div>
          {w.forecast.length > 0 && (
            <ul className="flex gap-2 overflow-x-auto mt-4">
              {w.forecast.map((h) => (
                <li key={h.time} className="flex-1 min-w-[52px] text-center bg-slate-800/60 rounded-lg py-2">
                  <p className="text-xs text-slate-400">{Number(h.time.slice(11, 13))}h</p>
                  <p className="text-lg leading-tight" title={wmoLabel(h.weather_code)}>{wmoIcon(h.weather_code)}</p>
                  <p className="text-xs text-slate-200">{num(h.temp)}°</p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {sol && (
        <div className="flex flex-wrap gap-x-6 gap-y-2 mt-4 text-sm text-slate-300">
          <span className="flex items-center gap-2"><Sunrise size={18} className="text-solar-400" /> Nasce às {horaLocal(sol.sunrise)}</span>
          <span className="flex items-center gap-2"><Sunset size={18} className="text-solar-400" /> Se põe às {horaLocal(sol.sunset)}</span>
        </div>
      )}
    </Painel>
  );
}
