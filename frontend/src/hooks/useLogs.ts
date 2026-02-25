// src/hooks/useLogs.ts — Hook para consulta de logs do sistema unificado
import { useState, useCallback, useRef } from "react";
import { api } from "@/lib/api";
import type { LogRecord, LogLevel, LogsStatsResponse } from "@/types/telemetry";

export interface UseLogsParams {
  nivel?: LogLevel | "";
  source?: string;
  limite?: number;
  busca?: string;
  desde?: string;
  ate?: string;
}

export interface UseLogsReturn {
  logs: LogRecord[];
  stats: LogsStatsResponse | null;
  sources: string[];
  loading: boolean;
  error: string | null;
  fetchLogs: (params?: UseLogsParams) => Promise<void>;
  refresh: () => void;
  purge: (keepDays?: number) => Promise<{ deleted: number }>;
}

export function useLogs(initialParams?: UseLogsParams): UseLogsReturn {
  const [logs, setLogs]       = useState<LogRecord[]>([]);
  const [stats, setStats]     = useState<LogsStatsResponse | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState<string | null>(null);
  const lastParamsRef         = useRef<UseLogsParams | undefined>(initialParams);

  const fetchLogs = useCallback(async (params?: UseLogsParams) => {
    const p = params ?? lastParamsRef.current;
    lastParamsRef.current = p;
    setLoading(true);
    setError(null);
    try {
      const res = await api.logs({
        nivel:  p?.nivel   as LogLevel | undefined || undefined,
        source: p?.source  || undefined,
        limite: p?.limite  ?? 300,
        busca:  p?.busca   || undefined,
        desde:  p?.desde   || undefined,
        ate:    p?.ate     || undefined,
      });
      setLogs(res.logs);
      setSources(res.sources_disponiveis);
      setStats({
        por_nivel:  res.stats.por_nivel,
        por_source: res.stats.por_source,
        sources:    res.sources_disponiveis,
      });
    } catch (e: any) {
      setError(e?.message ?? "Erro ao carregar logs");
    } finally {
      setLoading(false);
    }
  }, []);

  const refresh = useCallback(() => {
    fetchLogs(lastParamsRef.current);
  }, [fetchLogs]);

  const purge = useCallback(async (keepDays = 7) => {
    const res = await api.logsPurge(keepDays);
    refresh();
    return res;
  }, [refresh]);

  return { logs, stats, sources, loading, error, fetchLogs, refresh, purge };
}
