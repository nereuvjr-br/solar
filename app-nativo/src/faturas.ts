// As contas de luz organizadas por mês (as mesmas contas de frontend/src/lib/faturas.ts). Só cálculo: não fala com o servidor.
import type { Fatura, FaturasResumo } from "./tipos";

type Unidade = FaturasResumo["unidades"][number];

export interface MesContas {
  ref: string;
  faturas: Fatura[];
  /** true quando há conta de todas as casas que deveriam ter uma neste mês */
  completo: boolean;
  /** as casas cuja conta deste mês falta colocar */
  faltam: Unidade[];
  pago: number;
  economia: number;
  semSolar: number;
  consumo: number;
  injetado: number;
  semCredito: number;
}

const soma = (l: Fatura[], f: (x: Fatura) => number | null) => l.reduce((t, x) => t + (f(x) ?? 0), 0);
const corrido = (ref: string) => Number(ref.slice(0, 4)) * 12 + Number(ref.slice(5, 7));

/**
 * As casas que precisam ter conta no mês: a partir da primeira conta de cada uma. Depois da última conta ela ainda é cobrada no mês
 * seguinte (pode só não ter chegado) e deixa de ser com 2 meses ou mais sem conta (a unidade foi encerrada).
 */
export function casasDoMes(r: Pick<FaturasResumo, "unidades" | "faturas">, ref: string): Unidade[] {
  return r.unidades.filter((u) => {
    const meses = r.faturas.filter((f) => f.uc === u.uc).map((f) => corrido(f.referencia));
    return meses.length > 0 && corrido(ref) >= Math.min(...meses) && corrido(ref) - Math.max(...meses) < 2;
  });
}

/** Um item por mês, do mais recente ao mais antigo */
export function porMes(r: Pick<FaturasResumo, "unidades" | "faturas">): MesContas[] {
  const refs = [...new Set(r.faturas.map((f) => f.referencia))].sort().reverse();
  return refs.map((ref) => {
    const l = r.faturas.filter((f) => f.referencia === ref);
    const faltam = casasDoMes(r, ref).filter((u) => !l.some((f) => f.uc === u.uc));
    const pago = soma(l, (f) => f.valor_total);
    const economia = soma(l, (f) => f.economia_rs);
    return {
      ref, faturas: l, pago, economia, faltam,
      completo: faltam.length === 0,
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
  f.valor_total - f.ajuste_gd_rs - f.cip_rs - f.encargos_rs - f.bandeira_rs - (f.outros_rs ?? 0) + f.credito_rs;

/** As parcelas que, somadas, dão exatamente o valor da conta */
export function composicao(f: Fatura): Parcela[] {
  return [
    { nome: "Energia puxada da rede", valor: energiaCheia(f), nota: "Tudo o que passou pelo relógio, a preço cheio" },
    { nome: "Desconto dos créditos", valor: -f.credito_rs, nota: "Energia das placas devolvida em desconto" },
    { nome: "Taxa pelo uso dos fios", valor: f.ajuste_gd_rs, nota: "Cobrada por lei sobre os créditos usados" },
    { nome: "Iluminação pública", valor: f.cip_rs, nota: "Taxa da prefeitura, igual com ou sem solar" },
    { nome: "Bandeira tarifária", valor: f.bandeira_rs, nota: "Acréscimo quando gerar energia está mais caro no país" },
    { nome: "Juros e multa", valor: f.encargos_rs, nota: "Por atraso em conta anterior" },
    { nome: "Outras cobranças", valor: f.outros_rs ?? 0, nota: "Itens que o painel não reconheceu. Confira na conta" },
  ].filter((p) => Math.abs(p.valor) >= 0.005);
}

/** As contas a vencer de hoje em diante, da mais próxima à mais distante. dias = quantos faltam (0 = hoje). O painel não sabe quais já foram pagas. */
export function vencimentos(faturas: Fatura[], hoje: string): { f: Fatura; dias: number }[] {
  return faturas.filter((f) => f.vencimento >= hoje).sort((a, b) => a.vencimento.localeCompare(b.vencimento))
    .map((f) => ({ f, dias: Math.round((Date.parse(f.vencimento) - Date.parse(hoje)) / 86_400_000) }));
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
/** "2026-12" → "dezembro de 2026" */
export const mesLongo = (ref: string) => `${MESES[Number(ref.slice(5, 7)) - 1]} de ${ref.slice(0, 4)}`;
