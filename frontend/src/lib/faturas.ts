// src/lib/faturas.ts — Contas derivadas das faturas, usadas nas páginas Contas e Painel completo
import type { Fatura, FaturasResumo } from "@/types/telemetry";

export interface MesContas {
  ref: string;
  faturas: Fatura[];
  /** true quando há fatura de todas as casas esperadas no mês; quem decide é o servidor (totais.meses) */
  completo: boolean;
  pago: number;
  economia: number;
  semSolar: number;
  consumo: number;
  injetado: number;
  semCredito: number;
}

const soma = (l: Fatura[], f: (x: Fatura) => number | null) => l.reduce((t, x) => t + (f(x) ?? 0), 0);

/** Um item por mês, do mais recente ao mais antigo */
export function porMes(r: FaturasResumo): MesContas[] {
  const refs = [...new Set(r.faturas.map((f) => f.referencia))].sort().reverse();
  return refs.map((ref) => {
    const l = r.faturas.filter((f) => f.referencia === ref);
    const pago = soma(l, (f) => f.valor_total);
    const economia = soma(l, (f) => f.economia_rs);
    return {
      ref, faturas: l, pago, economia,
      completo: r.totais.meses.includes(ref),
      semSolar: pago + economia,
      consumo: soma(l, (f) => f.consumo_kwh),
      injetado: soma(l, (f) => f.injetado_kwh),
      semCredito: soma(l, (f) => f.pago_cheio_kwh),
    };
  });
}

export interface Parcela { nome: string; valor: number; nota?: string }

/** Preço cheio da energia puxada da rede, antes do desconto dos créditos */
export const energiaCheia = (f: Fatura) =>
  f.valor_total - f.ajuste_gd_rs - f.cip_rs - f.encargos_rs - f.outros_rs - f.bandeira_rs + f.credito_rs;

/** As parcelas que, somadas, dão exatamente o valor da fatura */
export function composicao(f: Fatura): Parcela[] {
  return [
    { nome: "Energia puxada da rede", valor: energiaCheia(f), nota: "Tudo o que passou pelo relógio, a preço cheio" },
    { nome: "Desconto dos créditos", valor: -f.credito_rs, nota: "Energia das placas devolvida em desconto" },
    { nome: "Taxa pelo uso dos fios", valor: f.ajuste_gd_rs, nota: "Cobrada por lei sobre os créditos usados" },
    { nome: "Iluminação pública", valor: f.cip_rs, nota: "Taxa da prefeitura, igual com ou sem solar" },
    { nome: "Bandeira tarifária", valor: f.bandeira_rs, nota: "Acréscimo quando gerar energia está mais caro no país" },
    { nome: "Juros e multa", valor: f.encargos_rs, nota: "Por atraso em conta anterior" },
    { nome: "Outras cobranças", valor: f.outros_rs, nota: "Itens que o painel não conhece; veja o nome na conta" },
  ].filter((p) => Math.abs(p.valor) >= 0.005);
}
