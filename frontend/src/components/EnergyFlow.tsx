// src/components/EnergyFlow.tsx — O caminho da energia, em três passos
"use client";

import { ChevronRight, Home, PanelsTopLeft, Zap } from "lucide-react";

export function EnergyFlow({ gerando }: { gerando: boolean }) {
  const passos = [
    { icone: <PanelsTopLeft size={26} />, nome: "Placas",      texto: "captam o sol" },
    { icone: <Zap size={26} />,           nome: "Inversor",    texto: "deixa a energia pronta para uso" },
    { icone: <Home size={26} />,          nome: "Casa e rede", texto: "a casa usa; a sobra vira crédito" },
  ];
  return (
    <ol className="flex items-start justify-between gap-1">
      {passos.map((p, i) => (
        <li key={p.nome} className="contents">
          {i > 0 && (
            <ChevronRight size={22} aria-hidden
              className={`shrink-0 mt-4 ${gerando ? "text-solar-400 motion-safe:animate-pulse" : "text-slate-600"}`} />
          )}
          <div className="flex-1 min-w-0 text-center">
            <span className={`inline-flex items-center justify-center w-14 h-14 rounded-full ${
              gerando ? "bg-solar-500/20 text-solar-400" : "bg-slate-800 text-slate-400"}`}>
              {p.icone}
            </span>
            <p className="text-sm font-semibold text-white mt-2">{p.nome}</p>
            <p className="text-xs text-slate-400 mt-0.5">{p.texto}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
