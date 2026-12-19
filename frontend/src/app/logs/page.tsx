// src/app/logs/page.tsx — Logs unificados do sistema
"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useLogs } from "@/hooks/useLogs";
import { Button } from "@/components/ui/Button";
import { Vazio } from "@/components/charts";
import type { LogLevel } from "@/types/telemetry";

const NIVEIS: { valor: LogLevel | ""; nome: string }[] = [
  { valor: "",        nome: "Todos os níveis" },
  { valor: "INFO",    nome: "Info ou acima" },
  { valor: "WARNING", nome: "Avisos ou acima" },
  { valor: "ERROR",   nome: "Só erros" },
];

const COR_NIVEL: Record<LogLevel, string> = {
  DEBUG: "text-slate-400", INFO: "text-sky-300", WARNING: "text-amber-300",
  ERROR: "text-red-300", CRITICAL: "text-red-300 font-bold",
};

const campo = "bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-solar-500";

export default function LogsPage() {
  const { logs, sources, loading, error, fetchLogs, refresh } = useLogs();
  const [nivel, setNivel] = useState<LogLevel | "">("");
  const [source, setSource] = useState("");
  const [busca, setBusca] = useState("");

  useEffect(() => {
    const t = setTimeout(() => fetchLogs({ nivel, source, busca }), 300);
    return () => clearTimeout(t);
  }, [nivel, source, busca, fetchLogs]);

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1400px] mx-auto">
      <h1 className="text-xl font-bold">Logs</h1>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Nível" value={nivel} onChange={(e) => setNivel(e.target.value as LogLevel | "")} className={campo}>
          {NIVEIS.map((n) => <option key={n.valor} value={n.valor}>{n.nome}</option>)}
        </select>
        <select aria-label="Módulo" value={source} onChange={(e) => setSource(e.target.value)} className={campo}>
          <option value="">Todos os módulos</option>
          {sources.map((s) => <option key={s}>{s}</option>)}
        </select>
        <input aria-label="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar na mensagem" className={`${campo} flex-1 min-w-[180px]`} />
        <Button variant="secondary" onClick={refresh} loading={loading} icon={<RefreshCw size={14} />}>Atualizar</Button>
      </div>

      {error && <Vazio>Não foi possível carregar os logs.</Vazio>}
      {!error && !loading && logs.length === 0 && <Vazio>Nenhum log com esses filtros.</Vazio>}
      {logs.length > 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-x-auto">
          <table className="w-full text-xs font-mono">
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className="border-b border-gray-800/60 last:border-0 align-top">
                  <td className="px-3 py-1.5 text-gray-400 whitespace-nowrap">{l.timestamp.slice(0, 19).replace("T", " ")}</td>
                  <td className={`px-3 py-1.5 ${COR_NIVEL[l.level] ?? ""}`}>{l.level}</td>
                  <td className="px-3 py-1.5 text-gray-400 whitespace-nowrap">{l.source}</td>
                  <td className="px-3 py-1.5 text-gray-200 break-words min-w-[260px]">{l.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
