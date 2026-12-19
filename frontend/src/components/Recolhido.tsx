// src/components/Recolhido.tsx — Área que abre e fecha com um clique
"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

export function Recolhido({ titulo, aberto: inicial = false, children }: {
  titulo: ReactNode; aberto?: boolean; children: ReactNode;
}) {
  const [aberto, setAberto] = useState(inicial);
  return (
    <section className="bg-slate-900 border border-slate-800 rounded-xl min-w-0">
      <h3>
        <button type="button" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}
          className="w-full flex items-center gap-3 px-4 md:px-5 py-4 text-sm font-semibold text-slate-200 hover:text-white text-left">
          <span className="flex-1 min-w-0">{titulo}</span>
          <ChevronDown size={18} className={`shrink-0 transition-transform ${aberto ? "rotate-180" : ""}`} />
        </button>
      </h3>
      {aberto && <div className="px-4 md:px-5 pb-5">{children}</div>}
    </section>
  );
}

export function Glossario({ palavras }: { palavras: [string, string][] }) {
  return (
    <dl className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
      {palavras.map(([nome, texto]) => (
        <div key={nome}>
          <dt className="font-semibold text-white">{nome}</dt>
          <dd className="text-slate-300 mt-0.5">{texto}</dd>
        </div>
      ))}
    </dl>
  );
}
