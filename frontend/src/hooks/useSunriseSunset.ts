// src/hooks/useSunriseSunset.ts — Horários de nascer/pôr do sol via sunrise-sunset.org
import useSWR from "swr";
import { useEffect, useState } from "react";

export interface SunriseSunsetData {
  sunrise: Date;
  sunset:  Date;
  /** Início da janela solar com margem (minutos antes do nascer) */
  windowStart: Date;
  /** Fim da janela solar com margem (minutos após o pôr) */
  windowEnd:   Date;
  /** Duração total do dia solar em minutos */
  dayDurationMin: number;
  /** true = estamos dentro da janela solar agora */
  isSolarPeriod: boolean;
}

function localISODate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

async function fetchSunriseSunset(lat: number, lon: number): Promise<SunriseSunsetData> {
  const today = localISODate();
  const res = await fetch(
    `https://api.sunrise-sunset.org/json?lat=${lat}&lng=${lon}&date=${today}&formatted=0`
  );
  if (!res.ok) throw new Error("Falha ao buscar sunrise-sunset.org");
  const json = await res.json();

  const sunrise = new Date(json.results.sunrise);
  const sunset  = new Date(json.results.sunset);

  const MARGIN_MS = 30 * 60 * 1000; // 30 min
  const windowStart = new Date(sunrise.getTime() - MARGIN_MS);
  const windowEnd   = new Date(sunset.getTime()  + MARGIN_MS);
  const dayDurationMin = Math.round((sunset.getTime() - sunrise.getTime()) / 60000);
  const now = new Date();

  return {
    sunrise,
    sunset,
    windowStart,
    windowEnd,
    dayDurationMin,
    isSolarPeriod: now >= windowStart && now <= windowEnd,
  };
}

/** Retorna quantos ms faltam para o próximo evento (nascer ou pôr do sol) */
function msUntilNext(data: SunriseSunsetData): { label: string; ms: number } {
  const now = new Date().getTime();
  const rise = data.sunrise.getTime();
  const set  = data.sunset.getTime();

  if (now < rise) return { label: "nascer do sol",  ms: rise - now };
  if (now < set)  return { label: "pôr do sol",     ms: set  - now };
  // Após o pôr — próximo nascer é amanhã, estimamos +24h - (now - rise)
  // O SWR vai revalidar à meia-noite com a data de amanhã
  const tomorrowRise = rise + 24 * 3600 * 1000;
  return { label: "nascer do sol", ms: tomorrowRise - now };
}

/** Formata ms em HH:MM:SS */
function fmtCountdown(ms: number): string {
  if (ms <= 0) return "00:00:00";
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h, m, sec].map((v) => String(v).padStart(2, "0")).join(":");
}

export function useSunriseSunset(lat = -7.1932314, lon = -35.8829929) {
  const { data, error, isLoading } = useSWR(
    `sunrise-${lat}-${lon}-${localISODate()}`,  // chave muda ao virar o dia local
    () => fetchSunriseSunset(lat, lon),
    {
      // Revalida a cada hora (ao virar o dia pega os dados do dia seguinte)
      refreshInterval: 60 * 60 * 1000,
      revalidateOnFocus: false,
    }
  );

  // Countdown em tempo real (atualiza a cada segundo)
  const [countdown, setCountdown]   = useState("--:--:--");
  const [nextLabel, setNextLabel]   = useState("");
  // Inicia como true: enquanto a API ainda carrega, não disparar alertas de
  // "sem comunicação" — é mais seguro assumir período solar até ter certeza.
  const [nowSolar, setNowSolar]     = useState(true);
  const [progress, setProgress]     = useState(0); // 0-100% do dia solar

  // Sol alto o bastante para a usina ter de estar gerando. Sem a API, vale o relógio.
  const [solFirme, setSolFirme] = useState(false);

  useEffect(() => {
    if (!data) {
      const h = new Date().getHours();
      setSolFirme(h >= 7 && h < 16);
      return;
    }
    const tick = () => {
      const { label, ms } = msUntilNext(data);
      setCountdown(fmtCountdown(ms));
      setNextLabel(label);

      const now = new Date().getTime();
      setNowSolar(now >= data.windowStart.getTime() && now <= data.windowEnd.getTime());

      // Progresso dentro do dia solar (sunrise → sunset)
      const rise = data.sunrise.getTime();
      const set  = data.sunset.getTime();
      const raw  = ((now - rise) / (set - rise)) * 100;
      setProgress(Math.max(0, Math.min(100, raw)));
      setSolFirme(raw > 7 && raw < 93);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [data]);

  return { data: data ?? null, error, isLoading, solarLoading: isLoading, countdown, nextLabel, nowSolar, progress, solFirme };
}
