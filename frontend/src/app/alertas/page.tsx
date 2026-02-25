// src/app/alertas/page.tsx — Gestão de alertas do sistema
"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";
import type { AlertRecord } from "@/types/telemetry";
import {
  Bell,
  BellOff,
  CheckCheck,
  AlertTriangle,
  XCircle,
  Info,
  RefreshCw,
  CheckSquare,
  Square,
  ShieldCheck,
  Clock,
  Filter,
} from "lucide-react";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtDate(ts: string) {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(ts));
  } catch {
    return ts;
  }
}

function timeAgo(ts: string) {
  const diff = Date.now() - new Date(ts).getTime();
  const s = Math.floor(diff / 1000);
  if (s < 60) return `há ${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `há ${m}min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  return `há ${d}d`;
}

// ─── Severity config ──────────────────────────────────────────────────────────

const SEV: Record<
  string,
  { icon: React.ReactNode; bg: string; border: string; text: string; badge: string; label: string }
> = {
  critical: {
    icon: <XCircle size={15} />,
    bg: "bg-red-950/50",
    border: "border-red-700/40",
    text: "text-red-300",
    badge: "bg-red-600 text-white",
    label: "CRÍTICO",
  },
  warning: {
    icon: <AlertTriangle size={15} />,
    bg: "bg-yellow-950/40",
    border: "border-yellow-700/30",
    text: "text-yellow-200",
    badge: "bg-yellow-500 text-black",
    label: "ATENÇÃO",
  },
  info: {
    icon: <Info size={15} />,
    bg: "bg-blue-950/40",
    border: "border-blue-700/30",
    text: "text-blue-200",
    badge: "bg-blue-600 text-white",
    label: "INFO",
  },
};

type FilterTab = "todos" | "nao_lidos" | "ativos" | "criticos";

// ─── Component ────────────────────────────────────────────────────────────────

export default function AlertasPage() {
  const [alertas, setAlertas] = useState<AlertRecord[]>([]);
  const [totalNaoLidos, setTotalNaoLidos] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<FilterTab>("todos");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [marking, setMarking] = useState(false);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const params =
        tab === "nao_lidos" ? { apenas_nao_lidos: true } :
        tab === "ativos"    ? { apenas_ativos: true }    : {};
      const res = await api.alerts({ ...params, limite: 200 });
      let data = res.alertas;
      if (tab === "criticos") {
        data = data.filter((a) => a.severity === "critical");
      }
      setAlertas(data);
      setTotalNaoLidos(res.total_nao_lidos);
      setLastUpdate(new Date());
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, [tab]);

  // Initial load + auto-refresh every 30s
  useEffect(() => {
    setLoading(true);
    setSelected(new Set());
    load();
    const id = setInterval(load, 30_000);
    return () => clearInterval(id);
  }, [load]);

  // ── Selection helpers ──────────────────────────────────────────────────────

  const toggleSelect = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (selected.size === alertas.length) setSelected(new Set());
    else setSelected(new Set(alertas.map((a) => a.id)));
  };

  // ── Actions ───────────────────────────────────────────────────────────────

  const markSelected = async () => {
    if (selected.size === 0) return;
    setMarking(true);
    try {
      await api.markAlertsRead([...selected]);
      setSelected(new Set());
      await load();
    } catch (e) {
      setError(String(e));
    } finally {
      setMarking(false);
    }
  };

  const markAll = async () => {
    setMarking(true);
    try {
      await api.markAllAlertsRead();
      setSelected(new Set());
      await load();
    } catch (e) {
      setError(String(e));
    } finally {
      setMarking(false);
    }
  };

  // ── Tabs ──────────────────────────────────────────────────────────────────

  const TABS: { id: FilterTab; label: string }[] = [
    { id: "todos",     label: "Todos" },
    { id: "nao_lidos", label: `Não lidos${totalNaoLidos > 0 ? ` (${totalNaoLidos})` : ""}` },
    { id: "ativos",    label: "Ativos" },
    { id: "criticos",  label: "Críticos" },
  ];

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <main className="min-h-screen bg-gray-950 text-white p-6 lg:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-orange-500/20 border border-orange-500/30 flex items-center justify-center">
            <Bell size={20} className="text-orange-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Gestão de Alertas</h1>
            <p className="text-xs text-gray-400">
              Histórico completo de eventos do sistema
              {lastUpdate && (
                <span className="ml-2 text-gray-500">· atualizado {timeAgo(lastUpdate.toISOString())}</span>
              )}
            </p>
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={load}
            disabled={loading}
            title="Recarregar"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-gray-400 hover:text-white hover:bg-gray-800 border border-gray-700/50 transition-colors disabled:opacity-50"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            Atualizar
          </button>

          {selected.size > 0 && (
            <button
              onClick={markSelected}
              disabled={marking}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white transition-colors disabled:opacity-50"
            >
              <CheckCheck size={13} />
              Marcar selecionados ({selected.size})
            </button>
          )}

          {totalNaoLidos > 0 && (
            <button
              onClick={markAll}
              disabled={marking}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-gray-700 hover:bg-gray-600 text-white transition-colors disabled:opacity-50"
            >
              <CheckCheck size={13} />
              Marcar todos como lidos
            </button>
          )}
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Total", value: alertas.length, color: "text-white" },
          { label: "Não lidos", value: totalNaoLidos, color: totalNaoLidos > 0 ? "text-orange-400" : "text-green-400" },
          { label: "Críticos", value: alertas.filter((a) => a.severity === "critical").length, color: alertas.some((a) => a.severity === "critical") ? "text-red-400" : "text-gray-400" },
          { label: "Ativos", value: alertas.filter((a) => !a.resolved).length, color: alertas.some((a) => !a.resolved) ? "text-yellow-400" : "text-green-400" },
        ].map(({ label, value, color }) => (
          <div key={label} className="bg-gray-900 border border-gray-800 rounded-xl px-4 py-3">
            <p className="text-xs text-gray-500">{label}</p>
            <p className={`text-2xl font-bold ${color}`}>{value}</p>
          </div>
        ))}
      </div>

      {/* Filter tabs */}
      <div className="flex items-center gap-1 bg-gray-900 border border-gray-800 rounded-xl p-1 w-fit">
        <Filter size={13} className="text-gray-500 ml-2 mr-1" />
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              tab === id
                ? "bg-orange-500/20 text-orange-300 border border-orange-500/30"
                : "text-gray-400 hover:text-white hover:bg-gray-800"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Error */}
      {error && (
        <div className="rounded-xl bg-red-950/40 border border-red-700/40 px-4 py-3 text-sm text-red-300">
          Erro ao carregar alertas: {error}
        </div>
      )}

      {/* Table */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        {/* Table header */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-800 bg-gray-900/80">
          <button
            onClick={toggleAll}
            className="text-gray-500 hover:text-white transition-colors"
            title={selected.size === alertas.length ? "Desmarcar todos" : "Selecionar todos"}
          >
            {selected.size === alertas.length && alertas.length > 0
              ? <CheckSquare size={15} className="text-blue-400" />
              : <Square size={15} />
            }
          </button>
          <span className="text-xs text-gray-500 uppercase tracking-wider">Severidade</span>
          <span className="flex-1 text-xs text-gray-500 uppercase tracking-wider">Evento</span>
          <span className="text-xs text-gray-500 uppercase tracking-wider hidden md:block w-36 text-right">Horário</span>
          <span className="text-xs text-gray-500 uppercase tracking-wider w-24 text-center">Status</span>
        </div>

        {/* Rows */}
        {loading && alertas.length === 0 ? (
          <div className="flex items-center justify-center py-16 gap-2 text-gray-500">
            <RefreshCw size={16} className="animate-spin" />
            <span className="text-sm">Carregando alertas...</span>
          </div>
        ) : alertas.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-2 text-gray-500">
            <BellOff size={28} className="text-gray-700" />
            <p className="text-sm">Nenhum alerta encontrado</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-800">
            {alertas.map((alerta) => {
              const sev = SEV[alerta.severity] ?? SEV.info;
              const isSelected = selected.has(alerta.id);
              const isUnread = !alerta.lido;

              return (
                <div
                  key={alerta.id}
                  className={`flex items-start gap-3 px-4 py-3.5 transition-colors cursor-pointer select-none ${
                    isSelected
                      ? "bg-blue-950/30"
                      : isUnread
                      ? "bg-gray-800/40 hover:bg-gray-800/60"
                      : "hover:bg-gray-800/20"
                  }`}
                  onClick={() => toggleSelect(alerta.id)}
                >
                  {/* Checkbox */}
                  <div className="mt-0.5 shrink-0 text-gray-500">
                    {isSelected
                      ? <CheckSquare size={15} className="text-blue-400" />
                      : <Square size={15} />
                    }
                  </div>

                  {/* Severity badge */}
                  <div className="shrink-0 mt-0.5">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${sev.badge}`}>
                      {sev.icon}
                      {sev.label}
                    </span>
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm ${isUnread ? "font-semibold text-white" : "font-medium text-gray-200"}`}>
                      {isUnread && (
                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-orange-400 mr-1.5 mb-0.5 align-middle" />
                      )}
                      {alerta.title}
                    </p>
                    <p className="text-xs text-gray-400 mt-0.5 line-clamp-2">{alerta.message}</p>

                    {/* Resolved info */}
                    {alerta.resolved && alerta.resolved_at && (
                      <p className="text-[10px] text-green-500 mt-1 flex items-center gap-1">
                        <ShieldCheck size={10} />
                        Resolvido em {fmtDate(alerta.resolved_at)}
                      </p>
                    )}
                  </div>

                  {/* Timestamp */}
                  <div className="shrink-0 text-right hidden md:block w-36">
                    <p className="text-xs text-gray-400">{fmtDate(alerta.timestamp)}</p>
                    <p className="text-[10px] text-gray-600 flex items-center justify-end gap-1 mt-0.5">
                      <Clock size={9} />
                      {timeAgo(alerta.timestamp)}
                    </p>
                  </div>

                  {/* Status */}
                  <div className="shrink-0 w-24 text-center">
                    {alerta.resolved ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-green-900/40 text-green-400 border border-green-700/30">
                        <ShieldCheck size={9} />
                        Resolvido
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-orange-900/40 text-orange-400 border border-orange-700/30 animate-pulse">
                        <Clock size={9} />
                        Ativo
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Footer */}
        {alertas.length > 0 && (
          <div className="px-4 py-2.5 border-t border-gray-800 bg-gray-900/50 text-xs text-gray-500 flex justify-between">
            <span>{alertas.length} alerta{alertas.length !== 1 ? "s" : ""}</span>
            {selected.size > 0 && (
              <span className="text-blue-400">{selected.size} selecionado{selected.size !== 1 ? "s" : ""}</span>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
