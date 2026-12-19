// src/components/AlertPanel.tsx — Avisos do sistema em linguagem simples
"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, XCircle, Info, X } from "lucide-react";
import type { Alert, AlertSeverity } from "@/hooks/useAlerts";

const ESTILO: Record<AlertSeverity, { icone: React.ReactNode; caixa: string; rotulo: string; texto: string }> = {
  critical: { icone: <XCircle size={22} />,       caixa: "bg-red-950/50 border-red-700/60",     texto: "text-red-300",   rotulo: "Precisa de ação" },
  warning:  { icone: <AlertTriangle size={22} />, caixa: "bg-amber-950/30 border-amber-700/50", texto: "text-amber-300", rotulo: "Vale conferir" },
  info:     { icone: <Info size={22} />,          caixa: "bg-slate-900 border-slate-700",       texto: "text-sky-300",   rotulo: "Para saber" },
};

export function AlertPanel({ alerts }: { alerts: Alert[] }) {
  const [dispensados, setDispensados] = useState<Set<string>>(new Set());
  const visiveis = alerts.filter((a) => !dispensados.has(a.id));
  if (visiveis.length === 0) return null;

  return (
    <section aria-label="Avisos" className="space-y-3">
      {visiveis.map((a) => {
        const e = ESTILO[a.severity];
        return (
          <div key={a.id} className={`flex items-start gap-3 rounded-xl border p-4 ${e.caixa}`}>
            <span className={`shrink-0 mt-0.5 ${e.texto}`}>{e.icone}</span>
            <div className="flex-1 min-w-0">
              <p className={`text-xs font-semibold ${e.texto}`}>{e.rotulo}</p>
              <h2 className="text-base font-semibold text-white">{a.title}</h2>
              <p className="text-sm text-slate-300 mt-1 max-w-prose">{a.message}</p>
              <p className="text-xs text-slate-400 mt-2 flex flex-wrap gap-x-4 gap-y-1">
                {a.link && (
                  <Link href={a.link.href} className="text-sm text-white underline underline-offset-2">{a.link.texto}</Link>
                )}
                {a.detalhe && <span className="self-center">Para o instalador: {a.detalhe}</span>}
              </p>
            </div>
            <button type="button" aria-label="Dispensar aviso"
              onClick={() => setDispensados((p) => new Set([...p, a.id]))}
              className="shrink-0 p-1.5 -m-1.5 text-slate-400 hover:text-white">
              <X size={18} />
            </button>
          </div>
        );
      })}
    </section>
  );
}

/** Contagem de avisos ativos no menu */
export function AlertBadge({ count, hasCritical }: { count: number; hasCritical: boolean }) {
  if (count === 0) return null;
  return (
    <span
      className={`ml-auto text-[10px] font-black px-1.5 py-0.5 rounded-full min-w-[18px] text-center leading-none
        ${hasCritical ? "bg-red-600 text-white" : "bg-yellow-500 text-black"}`}
    >
      {count}
    </span>
  );
}
