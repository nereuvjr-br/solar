// src/components/AlertPanel.tsx — Painel de alertas do sistema
"use client";

import { useState } from "react";
import { AlertTriangle, XCircle, Info, X, ChevronDown, ChevronUp, BellOff } from "lucide-react";
import type { Alert, AlertSeverity } from "@/hooks/useAlerts";

interface AlertPanelProps {
  alerts: Alert[];
}

const SEV_CONFIG: Record<AlertSeverity, {
  icon: React.ReactNode;
  bg: string;
  border: string;
  text: string;
  badge: string;
  label: string;
}> = {
  critical: {
    icon: <XCircle size={15} />,
    bg: "bg-red-950/60",
    border: "border-red-700/50",
    text: "text-red-300",
    badge: "bg-red-600 text-white",
    label: "CRÍTICO",
  },
  warning: {
    icon: <AlertTriangle size={15} />,
    bg: "bg-yellow-950/50",
    border: "border-yellow-700/40",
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

export function AlertPanel({ alerts }: AlertPanelProps) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState(false);

  const visible = alerts.filter((a) => !dismissed.has(a.id));
  const critCount = visible.filter((a) => a.severity === "critical").length;
  const warnCount = visible.filter((a) => a.severity === "warning").length;

  const dismiss = (id: string) =>
    setDismissed((prev) => new Set([...prev, id]));

  if (visible.length === 0) return null;

  const hasCritical = critCount > 0;

  return (
    <div className={`rounded-xl border overflow-hidden shadow-lg ${
      hasCritical
        ? "border-red-700/60 shadow-red-900/30"
        : "border-yellow-700/40 shadow-yellow-900/20"
    }`}>
      {/* Header clicável */}
      <button
        type="button"
        className={`w-full flex items-center justify-between px-4 py-3 transition-colors ${
          hasCritical
            ? "bg-red-950/70 hover:bg-red-950/90"
            : "bg-yellow-950/50 hover:bg-yellow-950/70"
        }`}
        onClick={() => setCollapsed((v) => !v)}
      >
        <div className="flex items-center gap-3">
          <AlertTriangle
            size={16}
            className={hasCritical ? "text-red-400 animate-pulse" : "text-yellow-400"}
          />
          <span className={`text-sm font-bold uppercase tracking-wide ${
            hasCritical ? "text-red-200" : "text-yellow-200"
          }`}>
            {hasCritical ? "⚠ Alertas Críticos Ativos" : "Avisos do Sistema"}
          </span>
          <div className="flex gap-1.5">
            {critCount > 0 && (
              <span className="text-[10px] font-black bg-red-500 text-white px-2 py-0.5 rounded-full animate-pulse">
                {critCount} crítico{critCount > 1 ? "s" : ""}
              </span>
            )}
            {warnCount > 0 && (
              <span className="text-[10px] font-black bg-yellow-400 text-black px-2 py-0.5 rounded-full">
                {warnCount} aviso{warnCount > 1 ? "s" : ""}
              </span>
            )}
          </div>
        </div>
        <span className={hasCritical ? "text-red-500" : "text-yellow-600"}>
          {collapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </span>
      </button>

      {/* Lista de alertas */}
      {!collapsed && (
        <div className="divide-y divide-slate-800/50">
          {visible.map((alert) => {
            const cfg = SEV_CONFIG[alert.severity];
            return (
              <div
                key={alert.id}
                className={`flex items-start gap-3 px-4 py-3 ${cfg.bg} ${cfg.text}`}
              >
                <span className="mt-0.5 shrink-0">{cfg.icon}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${cfg.badge}`}>
                      {cfg.label}
                    </span>
                    <span className="text-xs font-semibold truncate">{alert.title}</span>
                  </div>
                  <p className="text-[11px] opacity-80 leading-snug">{alert.message}</p>
                </div>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); dismiss(alert.id); }}
                  className="shrink-0 mt-0.5 text-slate-600 hover:text-slate-300 transition-colors"
                  title="Dispensar"
                >
                  <X size={13} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Badge compacto para o Sidebar — mostra contagem de alertas ativos */
export function AlertBadge({ count, hasCritical }: { count: number; hasCritical: boolean }) {
  if (count === 0) return null;
  return (
    <span
      className={`ml-auto text-[10px] font-black px-1.5 py-0.5 rounded-full min-w-[18px] text-center leading-none
        ${hasCritical ? "bg-red-600 text-white animate-pulse" : "bg-yellow-500 text-black"}`}
    >
      {count}
    </span>
  );
}
