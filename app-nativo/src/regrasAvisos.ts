// As regras das notificações, sem rede, sem tela e sem Expo. Recebe os avisos do servidor, o que este telefone já mostrou, a hora, o
// sol e as preferências, e devolve o que mostrar, o que tirar da lista do telefone e o que guardar. Quem executa é tarefa.ts.
// O último id visto só avança depois que a notificação apareceu de verdade (fechar): com as notificações bloqueadas, nada se perde.
import { num, reais } from "./formato";
import type { Janela } from "./sol";
import { gravidadeDe, mensagemDe, ROTULO, textoDe, type Gravidade } from "./textosAvisos";
import type { AvisoServidor } from "./tipos";

const MIN = 60_000, HORA = 60 * MIN;
const REABRE = 40 * MIN; // o servidor reabre o mesmo aviso até 30 min depois de resolvido: até lá, continua de olho nele
const SIRENE_DE_NOVO = 30 * MIN; // o mesmo tipo de problema em outro aviso não toca de novo antes disto
const LEMBRETE_1 = HORA, LEMBRETE_N = 3 * HORA;
const VELHO = 7 * 24 * HORA; // o que se resolveu há mais tempo fica só na lista de Avisos
const FALHAS = 3, FALHAS_POR = 40 * MIN;

export interface Preferencias extends Record<Gravidade, boolean> {
  /** o resumo do dia, depois do pôr do sol */
  resumo: boolean;
  /** horas cheias em que só o grave faz barulho; os outros aparecem calados */
  silencio: boolean; silencioDas: number; silencioAte: number;
}
export const PREFERENCIAS: Preferencias = { critical: true, warning: true, info: true, resumo: true, silencio: true, silencioDas: 22, silencioAte: 6 };

/** Um aviso que já virou notificação neste telefone */
export interface Mostrado {
  id: number; alert_id: string; severity: Gravidade;
  aberto: boolean;
  /** quantas vezes tocou e quando foi a última (ms) */
  toques: number; toque: number;
  /** quando este telefone soube que se resolveu (ms) */
  fim?: number;
  /** a pessoa marcou como lido neste telefone: não precisa lembrar de novo */
  ciente?: boolean;
}
export interface Estado {
  /** o maior id já tratado */
  visto: number;
  /** true = ainda falta avisar do que está aberto agora (primeira checagem, entrada nova ou banco trocado) */
  inicio: boolean;
  banco: string;
  mostrados: Mostrado[];
  /** o aviso de id mais alto que o servidor já mostrou: se ele sumir ou mudar de hora, o banco voltou de uma cópia */
  marca?: { id: number; em: string };
  /** veio da versão 2.0.2: falta acompanhar os que já estavam abertos */
  migrar?: boolean;
  /** falta de leitura que começou de noite: espera o sol para saber se é problema */
  pendentes: number[];
  /** checagens seguidas em que o servidor não respondeu, e desde quando */
  falhas: number; falhaDesde: number; avisouServidor: boolean;
  pediuEntrar: boolean;
  /** a última checagem que deu certo e a última tentativa (0 = nenhuma) */
  ultima: number; tentativa: number;
  /** o dia do último resumo mostrado */
  resumo: string;
}
export const INICIO: Estado = {
  visto: 0, inicio: true, banco: "", mostrados: [], pendentes: [], falhas: 0, falhaDesde: 0, avisouServidor: false, pediuEntrar: false, ultima: 0, tentativa: 0, resumo: "",
};

export interface Notificacao {
  /** identificador fixo: mostrar de novo com a mesma chave troca a notificação anterior */
  chave: string;
  /** o canal: critical toca a sirene */
  severity: Gravidade;
  /** aparece sem som e sem vibrar */
  quieto: boolean;
  titulo: string; texto: string;
  data: { id?: number; alert_id?: string };
}
export interface Acao extends Notificacao {
  /** em vez de mostrar, tira da lista do telefone */
  tirar?: boolean;
  /** o menor id novo que esta notificação representa: se ela falhar, o visto não passa dele */
  desde?: number;
  /** o que guardar depois que deu certo */
  depois: (e: Estado) => Estado;
}
/** base = o que guardar aconteça o que acontecer; ate = até onde o visto pode ir (null = não mexe nele) */
export interface Decisao { acoes: Acao[]; base: Estado; ate: number | null }

const PESO: Record<Gravidade, number> = { info: 0, warning: 1, critical: 2 };
const SEM_LEITURA = new Set(["offline", "sem_dados"]);
/** Avisos que são o mesmo problema visto de outro jeito: um toma o lugar do outro */
const FAMILIA: Record<string, string | undefined> = {
  offline: "leitura", sem_dados: "leitura", temp_warn: "temperatura", temp_crit: "temperatura", v_grid_low: "tensao", v_grid_high: "tensao",
};
const familia = (a: AvisoServidor) => FAMILIA[a.alert_id] ?? a.alert_id;
export const chaveDe = (id: number) => `aviso-${id}`;

// ─── Datas. O servidor manda "2026-12-21 14:54:10", na hora da usina ─────────

const dois = (n: number) => String(n).padStart(2, "0");
const msDe = (ts?: string | null) => Date.parse((ts ?? "").replace(" ", "T")) || 0;
const texto = (d: Date) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
const dia = (ts: string) => ts.slice(0, 10);
const hora = (ts: string) => ts.slice(11, 16);
const diaMes = (ts: string) => `${ts.slice(8, 10)}/${ts.slice(5, 7)}`;
const horaNum = (ts: string) => Number(ts.slice(11, 13)) + Number(ts.slice(14, 16)) / 60;
/** "às 14:32", ou "em 20/12 às 14:32" se não foi hoje */
export const quando = (ts: string, agora: Date) => (dia(ts) === dia(texto(agora)) ? `às ${hora(ts)}` : `em ${diaMes(ts)} às ${hora(ts)}`);
/** O mesmo depois da palavra "desde": "14:32" ou "20/12 às 14:32" */
const desdeDe = (ms: number, agora: Date) => quando(texto(new Date(ms)), agora).replace(/^(às|em) /, "");

function aconteceu(inicio: string, fim: string, agora: Date): string {
  const p = inicio.slice(0, 16) === fim.slice(0, 16) ? quando(inicio, agora)
    : dia(inicio) !== dia(fim) ? `de ${diaMes(inicio)} às ${hora(inicio)} até ${diaMes(fim)} às ${hora(fim)}`
    : dia(fim) === dia(texto(agora)) ? `das ${hora(inicio)} às ${hora(fim)}` : `em ${diaMes(inicio)}, das ${hora(inicio)} às ${hora(fim)},`;
  return `Aconteceu ${p} e já voltou ao normal.`;
}

/** A noite em que a hora cai, com o nome do dia em que ela amanhece; null = de dia. De noite o inversor dorme e não responder é normal. */
function noiteDe(ts: string, j: Janela): string | null {
  const h = horaNum(ts);
  if (h < j.firmeDas) return dia(ts);
  return h < j.por - 0.5 ? null : dia(texto(new Date(Date.parse(`${dia(ts)}T12:00:00`) + 24 * HORA)));
}

/** Está no horário de silêncio? O grave não obedece a ele. */
export function calado(p: Preferencias, agora: Date): boolean {
  const h = agora.getHours();
  if (!p.silencio) return false;
  return p.silencioDas <= p.silencioAte ? h >= p.silencioDas && h < p.silencioAte : h >= p.silencioDas || h < p.silencioAte;
}

// ─── A decisão ───────────────────────────────────────────────────────────────

export interface Entrada {
  estado: Estado;
  /** os avisos depois de estado.visto; com estado.inicio, os que estão abertos agora */
  novos: AvisoServidor[];
  /** como estão agora os de estado.mostrados e estado.pendentes */
  conhecidos: AvisoServidor[];
  agora: Date; janela: Janela; prefs: Preferencias;
  banco?: string;
  /** o maior id do servidor */
  maior?: number;
}

/** Depois de uma checagem que deu certo. */
export function decidir({ estado, novos, conhecidos, agora, janela, prefs, banco, maior = 0 }: Entrada): Decisao {
  const ms = agora.getTime(), silencio = calado(prefs, agora);
  const acoes: Acao[] = [];
  const porId = new Map(conhecidos.map((a) => [a.id, a]));
  const abertos = [...conhecidos, ...novos].filter((a) => !a.resolved);
  /** o problema não acabou: segue em outro aviso, igual ou mais grave */
  const segue = (a: AvisoServidor) => abertos.some((b) => b.id !== a.id && familia(b) === familia(a) && PESO[gravidadeDe(b)] >= PESO[gravidadeDe(a)]);

  /** A notificação de um aviso em aberto. `antes` = como ele estava guardado, se já foi mostrado; `toque` = quando o tipo tocou por último. */
  const aberta = (a: AvisoServidor, x: { quieto?: boolean; nota: string; comeco?: string; antes?: Mostrado; toque?: number; desde?: number }): Acao => {
    const severity = gravidadeDe(a);
    const novo: Mostrado = {
      id: a.id, alert_id: a.alert_id, severity, aberto: true, ciente: x.antes?.ciente,
      toques: x.quieto ? x.antes?.toques ?? 1 : (x.antes?.toques ?? 0) + 1, toque: x.quieto ? x.toque ?? ms : ms,
    };
    return {
      chave: chaveDe(a.id), severity, quieto: !!x.quieto || (silencio && severity !== "critical"), titulo: `${ROTULO[severity]}: ${textoDe(a).titulo}`,
      texto: [x.comeco, mensagemDe(a), x.nota].filter(Boolean).join("\n"), data: { id: a.id, alert_id: a.alert_id }, desde: x.desde,
      depois: (e) => ({ ...e, mostrados: [...e.mostrados.filter((m) => m.id !== a.id), novo], pendentes: e.pendentes.filter((id) => id !== a.id) }),
    };
  };
  /** O que já passou: sempre calado, com a cara de informação. */
  const passada = (a: AvisoServidor, titulo: string, corpo: string, x: { tirar?: boolean; desde?: number } = {}): Acao => ({
    chave: chaveDe(a.id), severity: "info", quieto: true, titulo, texto: corpo, data: { id: a.id, alert_id: a.alert_id }, ...x,
    depois: (e) => {
      const m = e.mostrados.find((y) => y.id === a.id) ?? { id: a.id, alert_id: a.alert_id, severity: gravidadeDe(a), toques: 0, toque: 0 };
      return { ...e, mostrados: [...e.mostrados.filter((y) => y !== m), { ...m, aberto: false, fim: ms }], pendentes: e.pendentes.filter((id) => id !== a.id) };
    },
  });

  // 1. Os que este telefone já mostrou: acabou, voltou ou continua
  const mostrados: Mostrado[] = [];
  for (const m of estado.mostrados) {
    const a = porId.get(m.id);
    // conta da última vez que se resolveu: entre duas checagens o servidor pode ter reaberto e encerrado a mesma linha de novo
    if (!a || (a.resolved && !m.aberto && ms - Math.max(m.fim ?? 0, msDe(a.resolved_at)) >= REABRE)) continue; // não precisa mais ser acompanhado
    mostrados.push(m);
    if (a.resolved) {
      if (m.aberto) acoes.push(passada(a, `✅ Resolvido ${quando(a.resolved_at ?? texto(agora), agora)}`, `${textoDe(a).titulo}. Começou ${quando(a.timestamp, agora)}.`, { tirar: segue(a) }));
      continue;
    }
    if (!prefs[gravidadeDe(a)]) continue;
    const desdeToque = ms - m.toque;
    if (!m.aberto) {
      acoes.push(aberta(a, { antes: m, toque: m.toque, quieto: m.toques > 0 && desdeToque < LEMBRETE_1, comeco: "O problema voltou.", nota: `A primeira vez foi ${quando(a.timestamp, agora)}.` }));
    } else if (gravidadeDe(a) === "critical" && !m.ciente && desdeToque >= (m.toques > 1 ? LEMBRETE_N : LEMBRETE_1) && !noiteDe(texto(agora), janela)) {
      acoes.push(aberta(a, { antes: m, comeco: `Ainda sem solução. Começou ${quando(a.timestamp, agora)}.`, nota: "Para não lembrar de novo, marque como lido em Avisos." }));
    }
  }

  // 2. Os novos e os que esperavam o sol. Repetições do mesmo tipo viram uma notificação só, a do aviso aberto ou mais recente
  const jaTem = new Set([...estado.mostrados.map((m) => m.id), ...estado.pendentes]);
  const esperavam = estado.pendentes.flatMap((id) => porId.get(id) ?? []);
  const pendentes: number[] = [];
  const grupos = new Map<string, AvisoServidor[]>();
  for (const a of [...esperavam, ...novos.filter((n) => !jaTem.has(n.id))]) grupos.set(a.alert_id, [...(grupos.get(a.alert_id) ?? []), a]);
  for (const g of grupos.values()) {
    g.sort((x, y) => Number(!!x.resolved) - Number(!!y.resolved) || y.id - x.id);
    const a = g[0], severity = gravidadeDe(a), iguais = mostrados.filter((m) => m.alert_id === a.alert_id && PESO[m.severity] >= PESO[severity]);
    if (!prefs[severity]) continue;
    const noite = SEM_LEITURA.has(a.alert_id) ? noiteDe(a.timestamp, janela) : null;
    const comeco = g.reduce((t, x) => (x.timestamp < t ? x.timestamp : t), a.timestamp);
    const vezes = g.reduce((t, x) => t + (x.ocorrencias ?? 1), 0);
    const ids = g.filter((x) => !jaTem.has(x.id)).map((x) => x.id);
    const desde = ids.length ? Math.min(...ids) : undefined;
    if (a.resolved) {
      const fim = a.resolved_at ?? a.ultima_vez ?? a.timestamp;
      if (segue(a) || iguais.some((m) => m.id > a.id) || (noite && noite === noiteDe(fim, janela)) || ms - msDe(fim) > VELHO) continue;
      const corpo = a.alert_id === "fora_do_ar" ? mensagemDe(a) : `${aconteceu(a.timestamp, fim, agora)}${vezes > 1 ? ` Foram ${vezes} vezes, a primeira ${quando(comeco, agora)}.` : ""}`;
      acoes.push(passada(a, textoDe(a).titulo, corpo, { desde }));
    } else {
      if (iguais.some((m) => m.aberto && !porId.get(m.id)?.resolved)) continue; // o mesmo problema, já mostrado (servidor antigo repete a linha)
      if (noite && noite === noiteDe(texto(agora), janela)) { pendentes.push(a.id); continue; }
      const toque = Math.max(0, ...iguais.map((m) => m.toque));
      acoes.push(aberta(a, { desde, toque, quieto: ms - toque < SIRENE_DE_NOVO, nota: vezes > 1 ? `Já aconteceu ${vezes} vezes, a primeira ${quando(comeco, agora)}.` : `Começou ${quando(comeco, agora)}.` }));
    }
    if (estado.pendentes.includes(a.id)) pendentes.push(a.id); // só sai da espera depois de aparecer
  }

  if (estado.avisouServidor) {
    acoes.push({
      chave: "servidor", severity: "info", quieto: true, titulo: `✅ O servidor da usina voltou a responder às ${hora(texto(agora))}`,
      texto: `Ficou sem responder desde ${desdeDe(estado.falhaDesde, agora)}. Se algo aconteceu na usina nesse tempo, há um aviso separado.`,
      data: {}, depois: (e) => ({ ...e, avisouServidor: false }),
    });
  }

  // Primeiro o que sai da lista e o que é calado; o mais grave e mais novo por último, para ficar no alto e a sirene dele não ser cortada
  const ordem = (x: Acao) => (x.tirar ? -1 : x.quieto ? 0 : 1 + PESO[x.severity]);
  acoes.sort((x, y) => ordem(x) - ordem(y) || (x.data.id ?? 0) - (y.data.id ?? 0));
  return {
    acoes, ate: Math.max(estado.visto, estado.inicio ? maior : 0, ...novos.map((a) => a.id)),
    base: { ...estado, banco: banco || estado.banco, mostrados, pendentes, falhas: 0, pediuEntrar: false, ultima: ms, tentativa: ms },
  };
}

/** Depois de executar tudo: avança o visto, mas não além de uma notificação que não apareceu. */
export function fechar(e: Estado, d: Decisao, falharam: Acao[]): Estado {
  if (d.ate === null) return e;
  const desde = falharam.flatMap((a) => a.desde ?? []);
  if (e.inicio) return desde.length ? e : { ...e, inicio: false, visto: d.ate };
  return { ...e, visto: desde.length ? Math.max(e.visto, Math.min(d.ate, Math.min(...desde) - 1)) : d.ate };
}

/** O banco do servidor foi recriado ou restaurado de uma cópia? Então os ids guardados aqui não valem mais. */
export const trocouBanco = (e: Estado, r: { banco_id: string; maior_id: number }): boolean =>
  (!!e.banco && !!r.banco_id && e.banco !== r.banco_id) || r.maior_id < e.visto;

/**
 * A cópia tem o mesmo banco_id, e os ids perdidos podem já ter sido usados de novo em outros avisos. `conhecidos` = a resposta do
 * servidor, que inclui o aviso da marca se ele ainda existir.
 */
export const marcaMudou = (e: Estado, conhecidos: AvisoServidor[]): boolean =>
  !!e.marca && conhecidos.find((a) => a.id === e.marca!.id)?.timestamp !== e.marca.em;
/** Guarda como marca o aviso de id mais alto desta lista, ou fica com a que já tinha. */
export const marcar = (e: Estado, lista: AvisoServidor[]): Estado =>
  ({ ...e, marca: lista.reduce((m, a) => (a.id > (m?.id ?? 0) ? { id: a.id, em: a.timestamp } : m), e.marca) });

/** Começa de novo pelos avisos abertos agora. */
export const recomecar = (e: Estado): Estado =>
  ({ ...e, visto: 0, inicio: true, banco: "", mostrados: [], marca: undefined, migrar: false, pendentes: [], pediuEntrar: false });

/**
 * A versão 2.0.2 só guardava o maior id visto. Os que ela já tocou e seguem abertos passam a ser acompanhados: não tocam agora, mas o
 * lembrete, o "Resolvido" e a volta do problema funcionam. Um servidor antigo repete a linha: de cada tipo fica só a mais nova.
 */
export function adotar(e: Estado, abertos: AvisoServidor[], agora: Date): Estado {
  const porTipo = new Map(abertos.filter((a) => !a.resolved && a.id <= e.visto).sort((x, y) => x.id - y.id).map((a) => [a.alert_id, a]));
  const mostrados = [...porTipo.values()].map((a): Mostrado => ({ id: a.id, alert_id: a.alert_id, severity: gravidadeDe(a), aberto: true, toques: 1, toque: agora.getTime() }));
  return { ...e, migrar: false, mostrados };
}

/** O servidor não respondeu, e o problema não é a internet do telefone. */
export function aposFalha(e: Estado, agora: Date, prefs: Preferencias): Decisao {
  const ms = agora.getTime(), falhaDesde = e.falhas ? e.falhaDesde : ms;
  const base = { ...e, falhas: e.falhas + 1, falhaDesde, tentativa: ms };
  const avisa = !e.avisouServidor && base.falhas >= FALHAS && ms - falhaDesde >= FALHAS_POR && (prefs.critical || prefs.warning);
  return {
    base, ate: null, acoes: avisa ? [{
      chave: "servidor", severity: "warning", quieto: calado(prefs, agora), titulo: `Sem notícias do servidor da usina desde ${desdeDe(falhaDesde, agora)}`,
      texto: "O telefone tentou várias vezes e o servidor não respondeu. A usina pode estar gerando normalmente, mas os avisos não chegam enquanto isso. Veja se há luz e internet na casa e se o servidor está ligado.",
      data: {}, depois: (x) => ({ ...x, avisouServidor: true }),
    }] : [],
  };
}

/** O servidor recusou o PIN guardado: sem entrar de novo, nenhum aviso chega. Avisa uma vez. */
export function pedirEntrada(e: Estado, agora: Date, prefs: Preferencias): Decisao {
  return {
    base: { ...e, tentativa: agora.getTime() }, ate: null, acoes: e.pediuEntrar ? [] : [{
      chave: "entrar", severity: "warning", quieto: calado(prefs, agora), titulo: "Entre de novo para continuar recebendo os avisos",
      texto: "O PIN guardado neste telefone não vale mais, e os avisos da usina pararam de chegar. Toque aqui e entre com o PIN atual.",
      data: {}, depois: (x) => ({ ...x, pediuEntrar: true }),
    }],
  };
}

// ─── Resumo do dia ───────────────────────────────────────────────────────────

/** O dia do resumo que falta mostrar, ou null: um por dia, só depois do pôr do sol. */
export function resumoDevido(e: Estado, agora: Date, janela: Janela, prefs: Preferencias): string | null {
  const hoje = dia(texto(agora));
  return prefs.resumo && e.resumo !== hoje && horaNum(texto(agora)) >= janela.por ? hoje : null;
}

export function acaoResumo(hoje: string, d: { kwh: number; previsto?: number | null; porKwh?: number | null }): Acao {
  const partes = [
    d.previsto ? `Isso é ${num((d.kwh / d.previsto) * 100)}% do esperado para um dia.` : "",
    d.porKwh ? `Vale cerca de ${reais(d.kwh * d.porKwh)} na conta de luz.` : "",
  ].filter(Boolean);
  return {
    chave: "resumo", severity: "info", quieto: true, titulo: `☀️ Hoje a usina gerou ${num(d.kwh, 1)} kWh`, texto: partes.join(" ") || "Resumo do dia.", data: {},
    depois: (e) => ({ ...e, resumo: hoje }),
  };
}

// ─── A lista da tela Avisos ──────────────────────────────────────────────────

/** As repetições do mesmo aviso no mesmo dia, juntas */
export interface Grupo {
  chave: string;
  /** do mais novo ao mais antigo */
  avisos: AvisoServidor[];
  severity: Gravidade;
  vezes: number;
  inicio: string;
  /** null = ainda aberto */
  fim: string | null;
  lido: boolean;
}

export function agrupar(lista: AvisoServidor[]): Grupo[] {
  const m = new Map<string, AvisoServidor[]>();
  for (const a of [...lista].sort((x, y) => y.id - x.id)) {
    const chave = `${a.alert_id} ${dia(a.timestamp)}`;
    m.set(chave, [...(m.get(chave) ?? []), a]);
  }
  return [...m].map(([chave, avisos]) => ({
    chave, avisos,
    severity: avisos.map(gravidadeDe).reduce((x, y) => (PESO[y] > PESO[x] ? y : x)),
    vezes: avisos.reduce((t, a) => t + (a.ocorrencias ?? 1), 0),
    inicio: avisos.reduce((t, a) => (a.timestamp < t ? a.timestamp : t), avisos[0].timestamp),
    fim: avisos.some((a) => !a.resolved) ? null : avisos.map((a) => a.resolved_at ?? a.ultima_vez ?? a.timestamp).sort().at(-1)!,
    lido: avisos.every((a) => a.lido),
  }));
}

/** "131 vezes · hoje, das 10:12 às 13:40" */
export function periodoDe(g: Grupo, agora: Date): string {
  const d = dia(g.inicio) === dia(texto(agora)) ? "hoje" : diaMes(g.inicio);
  const p = g.fim === null ? `${d}, desde ${hora(g.inicio)}` : g.fim.slice(0, 16) === g.inicio.slice(0, 16) ? `${d} às ${hora(g.inicio)}`
    : dia(g.fim) === dia(g.inicio) ? `${d}, das ${hora(g.inicio)} às ${hora(g.fim)}` : `de ${diaMes(g.inicio)} às ${hora(g.inicio)} até ${diaMes(g.fim)} às ${hora(g.fim)}`;
  return `${g.vezes > 1 ? `${g.vezes} vezes · ` : ""}${p}`;
}
