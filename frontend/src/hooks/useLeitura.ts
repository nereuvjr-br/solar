// src/hooks/useLeitura.ts — Leitura mais recente do inversor, juntando tempo real e API
import useSWR from "swr";
import { api } from "@/lib/api";
import { useSolarTelemetry } from "@/hooks/useSolarTelemetry";
import type { TelemetryRecord } from "@/types/telemetry";

const ms = (ts: string) => Date.parse(ts.replace(" ", "T"));

/** A API diz a idade da leitura (delta_s). O tempo real só vale se trouxer horário e for mais novo. */
export function juntar(ws: Partial<TelemetryRecord> | null, rest: TelemetryRecord | undefined): TelemetryRecord | null {
  if (!rest) return null;
  if (!ws?.timestamp || ws.timestamp <= rest.timestamp) return rest;
  const adiantado = (ms(ws.timestamp) - ms(rest.timestamp)) / 1000;
  return { ...rest, ...ws, delta_s: Math.max((rest.delta_s ?? 0) - adiantado, 0) };
}

export function useLeitura() {
  const { data: ws } = useSolarTelemetry();
  const { data: rest, isLoading } = useSWR("current", () => api.current(), { refreshInterval: 30_000 });
  return { d: juntar(ws, rest), isLoading };
}
