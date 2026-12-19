// src/lib/format.ts — Formatação pt-BR usada em todo o painel

export const num = (v: number | null | undefined, casas = 0) =>
  v == null ? "–" : v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });

export const reais = (v: number | null | undefined) =>
  v == null ? "–" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

/** "2026-12" → "Dez/26" */
export const mesCurto = (ref: string) => `${MESES[Number(ref.slice(5, 7)) - 1]}/${ref.slice(2, 4)}`;

/** "2026-12-19" → "19/12" */
export const diaCurto = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** "2026-12-19" → "19/12/2026" */
export const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

export const hojeISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Hora no fuso da usina: "17:36" */
export const horaLocal = (d: Date) =>
  d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Recife" });

const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "2026-12" → "dezembro de 2026" */
export const mesLongo = (ref: string) => `${MESES_LONGOS[Number(ref.slice(5, 7)) - 1]} de ${ref.slice(0, 4)}`;
