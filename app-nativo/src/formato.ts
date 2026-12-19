// Formatação pt-BR, escrita à mão: não depende do Intl do aparelho.
export function num(v: number | null | undefined, casas = 0): string {
  if (v == null || Number.isNaN(v)) return "–";
  const [inteiro, frac] = Math.abs(v).toFixed(casas).split(".");
  const milhar = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${v < 0 ? "-" : ""}${milhar}${frac ? `,${frac}` : ""}`;
}

export const reais = (v: number | null | undefined) => (v == null ? "–" : `R$ ${num(v, 2)}`);

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
/** "2026-12" → "Dez/26" */
export const mesCurto = (ref: string) => `${MESES[Number(ref.slice(5, 7)) - 1]}/${ref.slice(2, 4)}`;
/** "2026-12-19" → "19/12" */
export const diaCurto = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export const hojeISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** compara versões "1.2.10" > "1.2.9" */
export function versaoMaior(a: string, b: string): boolean {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}
