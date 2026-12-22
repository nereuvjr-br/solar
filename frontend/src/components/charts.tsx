// src/components/charts.tsx — Peças comuns dos gráficos
import type { ReactNode } from "react";
import { num } from "@/lib/format";

// Cores por entidade (validadas para daltonismo sobre o fundo #0f172a).
export const COR = {
  geradora:   "#3987e5",
  recebedora: "#d95926",
  sobra:      "#199e70",
  neutro:     "#94a3b8",
  outras:     "#a78bfa",
  grade:      "#1e293b",
  eixo:       "#94a3b8",
  fundo:      "#0f172a",
} as const;

export const eixo = {
  axisLine: false,
  tickLine: false,
  tick: { fontSize: 11, fill: COR.eixo },
} as const;

export const dica = {
  contentStyle: { backgroundColor: "#1e293b", border: "1px solid #334155", borderRadius: 8, fontSize: 12 },
  itemStyle:    { color: "#e2e8f0" },
  labelStyle:   { color: "#94a3b8", marginBottom: 4 },
  cursor:       { fill: "#334155", fillOpacity: 0.35 },
} as const;

export const legenda = {
  iconType: "circle" as const,
  iconSize: 8,
  formatter: (v: string) => <span className="text-slate-300">{v}</span>,
  wrapperStyle: { fontSize: 12, paddingTop: 8 },
};

export const emKwh = (v: number) => `${num(v)} kWh`;

export function Painel({ titulo, nota, acao, children, className = "" }: {
  titulo: string; nota?: ReactNode; acao?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={`bg-slate-900 border border-slate-800 rounded-xl p-4 md:p-5 min-w-0 ${className}`}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-200">{titulo}</h2>
          {nota && <p className="text-xs text-slate-400 mt-1 max-w-prose">{nota}</p>}
        </div>
        {acao}
      </div>
      {children}
    </section>
  );
}

export function Indicador({ rotulo, valor, unidade, nota, cor = "text-white", progresso }: {
  rotulo: string; valor: string; unidade?: string; nota?: ReactNode; cor?: string; progresso?: number | null;
}) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 min-w-0">
      <p className="text-xs text-slate-400">{rotulo}</p>
      <p className={`text-2xl font-bold mt-1 ${cor}`}>
        {valor}{unidade && <span className="text-sm font-normal text-slate-400 ml-1">{unidade}</span>}
      </p>
      {progresso != null && (
        <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden mt-2">
          <div className="h-full bg-solar-400 rounded-full" style={{ width: `${Math.max(0, Math.min(progresso, 100))}%` }} />
        </div>
      )}
      {nota && <div className="text-xs text-slate-400 mt-1.5">{nota}</div>}
    </div>
  );
}

export function Vazio({ children }: { children: ReactNode }) {
  return <div className="py-14 text-center text-sm text-slate-400">{children}</div>;
}
