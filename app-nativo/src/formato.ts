// Formatação pt-BR, escrita à mão (não depende do Intl do aparelho), e as contas das telas: datas, eixos dos gráficos, geração por
// mês e o tempo. Só cálculo: nada aqui usa o telefone, então os testes rodam no Node.
import type { DiaGeracao } from "./tipos";

export function num(v: number | null | undefined, casas = 0): string {
  if (v == null || !Number.isFinite(v)) return "–";
  const fixo = Math.abs(v).toFixed(casas);
  const [inteiro, frac] = fixo.split(".");
  const milhar = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${v < 0 && Number(fixo) !== 0 ? "-" : ""}${milhar}${frac ? `,${frac}` : ""}`;
}

export const reais = (v: number | null | undefined) => (v == null ? "–" : `R$ ${num(v, 2)}`);

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
/** "2026-12" → "Dez/26" */
export const mesCurto = (ref: string) => `${MESES[Number(ref.slice(5, 7)) - 1]}/${ref.slice(2, 4)}`;
/** "2026-12-19" → "19/12" */
export const diaCurto = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
/** "2026-12-19" → "19/12/2026" */
export const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** compara versões "1.2.10" > "1.2.9" */
export function versaoMaior(a: string, b: string): boolean {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

// ─── Datas: o dia é sempre "2026-12-19" e o mês, "2026-12" ───────────────────

const dois = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
const meioDia = (dia: string) => new Date(`${dia}T12:00:00`); // ao meio-dia nenhum fuso muda o dia
export const hojeISO = () => iso(new Date());
export const somarDias = (dia: string, n: number) => { const d = meioDia(dia); d.setDate(d.getDate() + n); return iso(d); };
export const somarMeses = (ref: string, n: number) => { const d = meioDia(`${ref}-01`); d.setMonth(d.getMonth() + n); return iso(d).slice(0, 7); };

const SEMANA = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
export const diaDaSemana = (dia: string) => SEMANA[meioDia(dia).getDay()];

/** As semanas do mês, de domingo a sábado, para o calendário. null = quadradinho de outro mês. */
export function semanasDoMes(ref: string): (string | null)[][] {
  const vazios = meioDia(`${ref}-01`).getDay();
  const total = Number(somarDias(`${somarMeses(ref, 1)}-01`, -1).slice(8, 10));
  return Array.from({ length: Math.ceil((vazios + total) / 7) }, (_, s) => Array.from({ length: 7 }, (_, i) => {
    const n = s * 7 + i - vazios + 1;
    return n >= 1 && n <= total ? `${ref}-${dois(n)}` : null;
  }));
}

/** Minutos do dia → "14:32" */
export const horaDosMinutos = (m: number) => `${dois(Math.floor(m / 60))}:${dois(Math.floor(m % 60))}`;

// ─── Gráficos ────────────────────────────────────────────────────────────────

/** O maior espaço normal entre duas leituras seguidas. Mais que isso é falta de leitura: a linha para e recomeça depois. */
export function intervaloMaximo(xs: number[], minimo: number): number {
  const d = xs.slice(1).map((x, i) => x - xs[i]).sort((a, b) => a - b);
  return Math.max(minimo, 4 * (d[Math.floor(d.length / 2)] ?? 0));
}

/** Os trechos sem falta de leitura: a posição da primeira e da última leitura de cada um. */
export function trechos(xs: number[], maximo: number): [number, number][] {
  const t: [number, number][] = [];
  xs.forEach((x, i) => { if (i > 0 && x - xs[i - 1] <= maximo) t[t.length - 1][1] = i; else t.push([i, i]); });
  return t;
}

/** A posição da leitura mais perto de x, com xs em ordem. -1 = não há leitura. */
export function maisPerto(xs: number[], x: number): number {
  let a = 0, b = xs.length - 1;
  while (b - a > 1) { const m = (a + b) >> 1; if (xs[m] <= x) a = m; else b = m; }
  return b < 0 ? -1 : Math.abs(xs[b] - x) < Math.abs(xs[a] - x) ? b : a;
}

/** O eixo com números redondos: de `lo` a `hi`, as linhas de grade e quantas casas os números delas pedem. */
export function escala(menor: number, maior: number, linhas = 4): { lo: number; hi: number; marcas: number[]; casas: number } {
  const vao = maior - menor > 1e-9 ? maior - menor : Math.max(Math.abs(maior) * 0.02, 1); // valor parado: uma faixa pequena em volta dele
  const bruto = vao / linhas, dez = 10 ** Math.floor(Math.log10(bruto));
  const passo = dez * (bruto / dez <= 1.001 ? 1 : bruto / dez <= 2.001 ? 2 : bruto / dez <= 5.001 ? 5 : 10);
  const de = Math.floor(menor / passo + 1e-6), ate = Math.max(Math.ceil(maior / passo - 1e-6), de + 1);
  const casas = Math.max(0, -Math.floor(Math.log10(passo) + 1e-6));
  const marcas = Array.from({ length: ate - de + 1 }, (_, i) => Number(((de + i) * passo).toFixed(casas)));
  return { lo: marcas[0], hi: marcas[marcas.length - 1], marcas, casas };
}

// ─── Geração por mês ─────────────────────────────────────────────────────────

export interface MesGeracao {
  ref: string;
  /** só dias terminados e medidos: o de hoje entra amanhã */
  dias: number;
  kwh: number;
  /** o esperado para os mesmos dias (null = o servidor ainda não disse quanto a usina deveria gerar) */
  previsto: number | null;
  emCurso: boolean;
  /** contra o mês anterior, só com os dias do mês que foram medidos nos dois; null = não há nenhum */
  anterior: { dias: number; pct: number } | null;
}

/** Soma a geração dia a dia por mês, do mais recente ao mais antigo, comparando sempre o mesmo número de dias. */
export function porMesGeracao(l: Pick<DiaGeracao, "dia" | "kwh">[], previstoDia: number | null | undefined, hoje: string): MesGeracao[] {
  const meses = new Map<string, Map<string, number>>(); // mês → dia do mês → kWh
  for (const { dia, kwh } of l) {
    if (dia >= hoje || !Number.isFinite(kwh)) continue;
    const ref = dia.slice(0, 7);
    if (!meses.has(ref)) meses.set(ref, new Map());
    meses.get(ref)!.set(dia.slice(8, 10), kwh);
  }
  const soma = (m: Map<string, number>, dias: string[]) => dias.reduce((t, d) => t + m.get(d)!, 0);
  return [...meses].sort(([a], [b]) => b.localeCompare(a)).map(([ref, m]) => {
    const antes = meses.get(somarMeses(ref, -1));
    const comuns = antes ? [...m.keys()].filter((d) => antes.has(d)) : [];
    const base = antes ? soma(antes, comuns) : 0;
    return {
      ref, dias: m.size, kwh: soma(m, [...m.keys()]), previsto: previstoDia ? previstoDia * m.size : null, emCurso: ref === hoje.slice(0, 7),
      anterior: base > 0 ? { dias: comuns.length, pct: (soma(m, comuns) / base - 1) * 100 } : null,
    };
  });
}

// ─── O tempo (Open-Meteo) ────────────────────────────────────────────────────

export interface Tempo { temperatura: number; nuvens: number; codigo: number; dia: boolean; horas: { hora: string; codigo: number; temperatura: number }[] }

/** Lê a resposta do Open-Meteo: agora e as próximas 6 horas. null = resposta sem o que a tela precisa. */
export function lerTempo(corpo: any): Tempo | null {
  const c = corpo?.current, h = corpo?.hourly;
  if (![c?.temperature_2m, c?.cloud_cover, c?.weather_code, c?.is_day].every((x) => typeof x === "number") || typeof c.time !== "string") return null;
  const horas = (Array.isArray(h?.time) ? h.time as string[] : [])
    .map((t, i) => ({ t, hora: `${Number(t.slice(11, 13))}h`, codigo: h.weather_code?.[i], temperatura: h.temperature_2m?.[i] }))
    .filter((x) => x.t > c.time && typeof x.codigo === "number" && typeof x.temperatura === "number") // as horas vêm no relógio da usina
    .slice(0, 6).map(({ hora, codigo, temperatura }) => ({ hora, codigo, temperatura }));
  return { temperatura: c.temperature_2m, nuvens: c.cloud_cover, codigo: c.weather_code, dia: c.is_day === 1, horas };
}

// Os códigos da Organização Meteorológica Mundial: o primeiro que servir, de cima para baixo.
const CEU: [number, string, string][] = [
  [95, "⛈️", "trovoada"], [82, "⛈️", "pancadas de chuva fortes"], [80, "🌦️", "pancadas de chuva"], [71, "❄️", "neve"], [65, "🌧️", "chuva forte"],
  [61, "🌧️", "chuva"], [51, "🌦️", "chuvisco"], [45, "🌫️", "nevoeiro"], [3, "☁️", "nublado"], [2, "⛅", "parcialmente nublado"], [1, "🌤️", "quase sem nuvens"], [0, "☀️", "céu limpo"],
];
/** O desenho e o nome do tempo. De noite o céu limpo não leva sol. */
export function ceu(codigo: number, dia = true): { icone: string; nome: string } {
  const [, icone, nome] = CEU.find(([c]) => codigo >= c) ?? CEU[CEU.length - 1];
  return { icone: !dia && codigo < 3 ? "🌙" : icone, nome };
}

/** O que o tempo de agora faz com a geração (as mesmas frases do site) */
export const efeitoDoTempo = (t: Tempo): string =>
  !t.dia ? "É noite: a geração volta ao amanhecer."
  : t.codigo >= 61 ? "Com chuva, a geração cai bastante."
  : t.codigo >= 45 ? "Tempo instável: a geração pode oscilar."
  : t.nuvens < 20 ? "Céu limpo: ótimo para gerar energia."
  : t.nuvens < 50 ? "Poucas nuvens: bom para gerar energia."
  : t.nuvens < 80 ? "Muitas nuvens: a geração cai um pouco."
  : "Céu fechado: a geração tende a ser baixa.";
