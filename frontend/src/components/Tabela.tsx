// src/components/Tabela.tsx — Tabela com ordenação, totais, colunas agrupadas e download
"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Download } from "lucide-react";
import { num } from "@/lib/format";

export interface Coluna<T> {
  nome: string;
  grupo?: string;
  valor: (linha: T) => number | string | null;
  formato?: (v: number | string) => string;
  /** Mostra o total da coluna no rodapé */
  soma?: boolean;
  /** Destaca valores acima de zero */
  atencao?: boolean;
  ajuda?: string;
}

const texto = <T,>(c: Coluna<T>, v: number | string | null) =>
  v == null ? "–" : c.formato ? c.formato(v) : typeof v === "number" ? num(v) : v;

function baixarCsv<T>(arquivo: string, colunas: Coluna<T>[], linhas: T[]) {
  const celula = (v: number | string | null) =>
    v == null ? "" : typeof v === "number" ? String(Math.round(v * 1e4) / 1e4).replace(".", ",") : `"${v.replace(/"/g, '""')}"`;
  const csv = [colunas.map((c) => celula(c.grupo ? `${c.grupo}: ${c.nome}` : c.nome)), ...linhas.map((l) => colunas.map((c) => celula(c.valor(l))))]
    .map((l) => l.join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = arquivo;
  a.click();
  URL.revokeObjectURL(url);
}

/** A primeira coluna identifica a linha e fica fixa ao rolar. Colunas sem nenhum dado são ocultadas. */
export function Tabela<T>({ colunas, linhas, id, arquivo, filtros }: {
  colunas: Coluna<T>[]; linhas: T[]; id: (l: T) => string; arquivo: string; filtros?: React.ReactNode;
}) {
  const [ordem, setOrdem] = useState<{ nome: string; desc: boolean } | null>(null);
  const visiveis = colunas.filter((c) => linhas.some((l) => c.valor(l) != null));
  const porColuna = visiveis.find((c) => c.nome === ordem?.nome);
  const ordenadas = !porColuna ? linhas : [...linhas].sort((a, b) => {
    const x = porColuna.valor(a), y = porColuna.valor(b);
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
    return (x < y ? -1 : x > y ? 1 : 0) * (ordem!.desc ? -1 : 1);
  });

  const grupos: { nome?: string; n: number }[] = [];
  visiveis.forEach((c) => {
    const g = grupos.at(-1);
    if (g && g.nome === c.grupo) g.n++; else grupos.push({ nome: c.grupo, n: 1 });
  });
  const inicioGrupo = (i: number) => i > 0 && visiveis[i].grupo !== visiveis[i - 1].grupo;
  const borda = (i: number) => (inicioGrupo(i) ? "border-l border-slate-700 pl-4" : "pl-3");
  const fixa = "sticky left-0 bg-slate-900";
  // Texto à esquerda, números à direita
  const lado = (c: Coluna<T>) => (linhas.some((l) => typeof c.valor(l) === "string" && !c.formato) ? "text-left" : "text-right");

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex flex-wrap gap-2">{filtros}</div>
        <button type="button" onClick={() => baixarCsv(arquivo, visiveis, ordenadas)}
          className="flex items-center gap-2 text-sm text-slate-200 border border-slate-700 rounded-lg px-3 py-1.5 hover:bg-slate-800">
          <Download size={14} /> Baixar planilha
        </button>
      </div>
      <div className="overflow-auto max-h-[640px]">
        <table className="w-full text-sm tabular-nums whitespace-nowrap">
          <thead className="sticky top-0 z-20 bg-slate-900">
            {grupos.some((g) => g.nome) && (
              <tr>
                {grupos.map((g, i) => (
                  <th key={i} colSpan={g.n} className={`pt-1 text-left text-xs font-semibold text-slate-300 ${i === 0 ? fixa : "border-l border-slate-700 pl-4"}`}>{g.nome}</th>
                ))}
              </tr>
            )}
            <tr className="text-xs text-slate-400">
              {visiveis.map((c, i) => {
                const ativa = ordem?.nome === c.nome;
                return (
                  <th key={c.nome} title={c.ajuda} aria-sort={ativa ? (ordem!.desc ? "descending" : "ascending") : undefined}
                    className={`font-medium py-2 pr-3 border-b border-slate-700 ${i === 0 ? `text-left ${fixa}` : `${lado(c)} ${borda(i)}`}`}>
                    <button type="button" onClick={() => setOrdem(ativa ? (ordem!.desc ? { nome: c.nome, desc: false } : null) : { nome: c.nome, desc: true })}
                      className={`inline-flex items-center gap-1 hover:text-white ${ativa ? "text-white" : ""}`}>
                      {c.nome}{ativa && (ordem!.desc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {ordenadas.map((l) => (
              <tr key={id(l)} className="group border-b border-slate-800/60 hover:bg-slate-800/50">
                {visiveis.map((c, i) => {
                  const v = c.valor(l);
                  const cor = v == null || v === 0 ? "text-slate-500" : c.atencao ? "text-amber-300" : "text-slate-200";
                  return i === 0
                    ? <th key={c.nome} scope="row" className={`py-2 pr-3 text-left font-medium text-white ${fixa} group-hover:bg-slate-800`}>{texto(c, v)}</th>
                    : <td key={c.nome} className={`py-2 pr-3 ${lado(c)} ${borda(i)} ${cor}`}>{texto(c, v)}</td>;
                })}
              </tr>
            ))}
          </tbody>
          {visiveis.some((c) => c.soma) && linhas.length > 1 && (
            <tfoot className="sticky bottom-0 bg-slate-900">
              <tr className="font-semibold text-white">
                {visiveis.map((c, i) => (
                  <td key={c.nome} className={`py-2.5 pr-3 border-t border-slate-600 ${i === 0 ? fixa : `text-right ${borda(i)}`}`}>
                    {i === 0 ? "Total" : c.soma ? texto(c, linhas.reduce((t, l) => t + (Number(c.valor(l)) || 0), 0)) : ""}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </>
  );
}
