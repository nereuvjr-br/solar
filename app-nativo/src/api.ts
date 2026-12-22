// A conversa com o servidor. Dois endereços para a mesma usina: na rede de casa (http, rápido) e pela internet (https,
// Cloudflare). O aplicativo testa o de casa ao abrir e sempre que uma chamada falha, e usa o que responder.
// A sessão (cookie "sessao", 30 dias) fica no cofre do telefone (SecureStore). 401 = a sessão acabou: entra de novo sozinho com o
// PIN guardado. Só volta para "Entrar" quando o servidor recusa o PIN ou a pessoa toca em Sair; ficar sem rede não apaga nada.
import type { File } from "expo-file-system";
import * as SecureStore from "expo-secure-store";

import { apagarCopias } from "./cache";
import { LOCAL, SERVIDOR } from "./config";
import type {
  AvisoServidor, Configuracao, DiaGeracao, Eu, FaturaLida, FaturasResumo, Historico, Leitura, Logs, LogsStats, NivelLog, RespostaAvisos, Resumo, Sol, Usina, Usuario,
} from "./tipos";

const COOKIE = "sessao-cookie";
// O usuário e o PIN ficam no cofre do telefone (Android Keystore) para entrar de novo sozinho quando a sessão de 30 dias acabar.
const CREDENCIAIS = "credenciais";
const USUARIO = "ultimo-usuario"; // quem entrou por último, para abrir sem internet

export type Onde = "casa" | "internet";
let onde: Onde = "internet";
const ouvintes = new Set<() => void>();
export const ondeEstou = (): Onde => onde;
export const baseUrl = (): string => (onde === "casa" ? LOCAL : SERVIDOR);
export const aoMudarEndereco = (f: () => void) => (ouvintes.add(f), () => void ouvintes.delete(f));

// O servidor respondeu à última chamada? A faixa "Sem conexão" (App.tsx) e os ganchos (dados.ts) acompanham.
let fora = false;
const ouvintesRede = new Set<() => void>();
export const semConexao = (): boolean => fora;
export const aoMudarConexao = (f: () => void) => (ouvintesRede.add(f), () => void ouvintesRede.delete(f));
function marcarFora(v: boolean) {
  if (v === fora) return;
  fora = v;
  ouvintesRede.forEach((f) => f());
}

let quandoPerderSessao: ((motivo: string) => void) | null = null;
export const aoPerderSessao = (f: ((motivo: string) => void) | null) => { quandoPerderSessao = f; };

/** O servidor recusou o PIN guardado, ou a pessoa saiu: é preciso entrar de novo. */
export class SemSessao extends Error {}
/** Qualquer outra falha, com a frase pronta para a tela. status 0 = não deu para falar com o servidor. */
export class Falhou extends Error {
  status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.status = status;
  }
}
/** O prazo da chamada acabou (o servidor pode ter recebido o pedido mesmo assim). */
class Demorou extends Error {}

export const SEM_REDE = "Sem conexão com o servidor. Confira a internet do telefone.";
const detalhe = (corpo: any): string | null => (typeof corpo?.detail === "string" ? corpo.detail : null);
function semResposta(e: unknown): Falhou {
  marcarFora(true);
  return new Falhou(0, e instanceof Demorou ? "O servidor demorou demais para responder. Tente de novo daqui a pouco." : SEM_REDE);
}

interface Resposta { r: Response; corpo: any }
/** Faz a chamada e lê a resposta inteira, tudo dentro do prazo. corpo = null quando não veio JSON. */
export async function comTempo(url: string, ms: number, init: RequestInit = {}): Promise<Resposta> {
  const c = new AbortController();
  let estourou = false;
  const t = setTimeout(() => { estourou = true; c.abort(); }, ms);
  try {
    const r = await fetch(url, { ...init, signal: c.signal });
    const texto = await r.text();
    let corpo: any = null;
    try { corpo = JSON.parse(texto); } catch { /* uma página de erro no caminho, não a nossa API */ }
    return { r, corpo };
  } catch (e) {
    throw estourou ? new Demorou() : e;
  } finally {
    clearTimeout(t);
  }
}

/** Testa o endereço de casa (1,5 s): só vale se responder como o nosso servidor. Sem resposta, vai pela internet. */
export async function escolherEndereco(): Promise<Onde> {
  let novo: Onde = "internet";
  if (LOCAL) {
    try {
      const { r, corpo } = await comTempo(`${LOCAL}/api/solar/acesso`, 1500);
      if (r.ok && corpo && "primeiro_acesso" in corpo) novo = "casa";
    } catch { /* fora de casa */ }
  }
  if (novo !== onde) {
    onde = novo;
    ouvintes.forEach((f) => f());
  }
  return onde;
}

export const cookieSalvo = () => SecureStore.getItemAsync(COOKIE);
const guardarCookie = (v: string | null) => (v === null ? SecureStore.deleteItemAsync(COOKIE) : SecureStore.setItemAsync(COOKIE, v));
/** Há sessão ou PIN guardado neste telefone? A tarefa em segundo plano só pergunta por avisos se houver. */
export const temAcesso = async (): Promise<boolean> => !!(await cookieSalvo()) || !!(await SecureStore.getItemAsync(CREDENCIAIS));

// Muda quando a pessoa sai: uma resposta que chega depois disso não vale mais (nem para guardar, nem para reabrir as telas).
let vez = 0;
async function esquecer(): Promise<void> {
  vez++;
  apagarCopias();
  await guardarCookie(null);
  await SecureStore.deleteItemAsync(CREDENCIAIS);
  await SecureStore.deleteItemAsync(USUARIO);
}

const PRAZO_PRIMEIRA = 6000;

interface Pedido {
  method?: string;
  json?: unknown;
  /** Formulário com arquivo. É uma função porque cada tentativa monta o seu: o mesmo corpo não serve duas vezes. */
  corpo?: () => FormData;
  prazo?: number;
  /** false = não repete sozinho quando a rede falha (o servidor pode ter recebido a primeira vez) */
  repete?: boolean;
}

async function bruto(caminho: string, p: Pedido = {}): Promise<Resposta> {
  const cookie = await cookieSalvo();
  const headers: Record<string, string> = { accept: "application/json" };
  if (cookie) headers.cookie = cookie;
  if (p.json !== undefined) headers["content-type"] = "application/json"; // no formulário, quem põe o tipo é o próprio fetch
  return comTempo(`${baseUrl()}/api/solar${caminho}`, p.prazo ?? 20_000, {
    method: p.method ?? "GET",
    headers,
    body: p.corpo ? p.corpo() : p.json !== undefined ? JSON.stringify(p.json) : undefined,
    credentials: cookie ? "omit" : "include",
  });
}

/** Entra de novo com o usuário e o PIN guardados. false = não há, ou o servidor os recusou. Sem resposta, lança Falhou. */
async function tentarReentrar(): Promise<boolean> {
  const c = await SecureStore.getItemAsync(CREDENCIAIS);
  let guardado: { login: string; pin: string } | null = null;
  try { guardado = c ? JSON.parse(c) : null; } catch { /* ilegível: vale como não haver */ }
  if (!guardado) return false;
  try {
    await entrar(guardado.login, guardado.pin, false);
    return true;
  } catch (e) {
    if (pinRecusado(e)) return false;
    throw e;
  }
}
let reentrando: Promise<boolean> | null = null, reentrouEm = 0;
/** Várias chamadas recebem 401 juntas: todas esperam a mesma entrada, e a resposta vale por 2 s. */
function reentrar(): Promise<boolean> {
  if (!reentrando || (reentrouEm && Date.now() - reentrouEm > 2000)) {
    reentrouEm = 0;
    reentrando = tentarReentrar().finally(() => { reentrouEm = Date.now(); });
  }
  return reentrando;
}

async function pedir<T>(caminho: string, p: Pedido = {}, jaReentrou = false): Promise<T> {
  const minha = vez;
  let resp: Resposta;
  try {
    // Uma conexão antiga pode ter morrido sem avisar (o servidor reiniciou, o telefone trocou de rede). O que só lê desiste dela
    // logo e tenta de novo com o prazo inteiro.
    resp = await bruto(caminho, p.method ? p : { ...p, prazo: PRAZO_PRIMEIRA });
  } catch (e) {
    // sem resposta: pode ter saído de casa (ou voltado): testa os dois endereços e tenta uma vez mais
    await escolherEndereco();
    if (p.repete === false || (p.corpo && e instanceof Demorou)) throw semResposta(e);
    try {
      resp = await bruto(caminho, p);
    } catch (e2) {
      throw semResposta(e2);
    }
  }
  if (minha !== vez) throw new SemSessao("saiu");
  const { r, corpo } = resp;
  if (r.status === 401) {
    if (jaReentrou) throw new Falhou(401, "O servidor não aceitou a entrada deste telefone. Tente de novo daqui a pouco.");
    if (await reentrar()) return pedir<T>(caminho, p, true);
    if (minha === vez) {
      await esquecer();
      quandoPerderSessao?.("O PIN guardado neste telefone não vale mais. Entre de novo.");
    }
    throw new SemSessao("a sessão acabou");
  }
  const texto = detalhe(corpo);
  if (corpo === null || (r.status >= 500 && !texto)) { // quem respondeu foi algo no caminho (Cloudflare, o site sem a API), não a API
    marcarFora(true);
    throw new Falhou(r.ok ? 0 : r.status, "O servidor da usina não está respondendo. Tente de novo em alguns minutos.");
  }
  marcarFora(false);
  if (!r.ok) throw new Falhou(r.status, texto ?? `Erro ${r.status} ao falar com o servidor.`);
  return corpo as T;
}

const get = <T>(c: string) => pedir<T>(c);
const post = <T>(c: string, json: unknown = {}) => pedir<T>(c, { method: "POST", json });
const apagar = <T>(c: string) => pedir<T>(c, { method: "DELETE" });

/** true = o servidor respondeu que o usuário ou o PIN está errado (e não que faltou rede). */
export const pinRecusado = (e: unknown): boolean => e instanceof Falhou && e.status === 401;

/** Entra. O cookie antigo só é trocado depois que o servidor aceita. */
export async function entrar(login: string, pin: string, lembrar = true): Promise<void> {
  const minha = vez;
  const tentar = () => comTempo(`${baseUrl()}/api/solar/login`, 20_000, {
    method: "POST", headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ login, senha: pin }), credentials: "include",
  });
  let resp: Resposta;
  try {
    resp = await tentar();
  } catch {
    await escolherEndereco();
    try { resp = await tentar(); } catch (e) { throw semResposta(e); }
  }
  if (minha !== vez) throw new SemSessao("saiu");
  const { r, corpo } = resp;
  if (!r.ok || corpo === null) {
    const texto = detalhe(corpo);
    if (!texto) marcarFora(true); // sem a frase da nossa API não dá para dizer que o PIN está errado
    throw new Falhou(texto ? r.status : 0, texto ?? "O servidor da usina não está respondendo. Tente de novo em alguns minutos.");
  }
  marcarFora(false);
  const achou = /sessao=[^;,\s]+/.exec(r.headers.get("set-cookie") ?? "");
  await guardarCookie(achou ? achou[0] : null); // sem ele, o Android guarda o cookie sozinho (credentials: "include")
  if (lembrar) await guardarPin(login, pin);
}

/** Depois de trocar o PIN, o aplicativo passa a guardar o novo (a troca encerra as outras sessões, não esta). */
export const guardarPin = (login: string, pin: string) => SecureStore.setItemAsync(CREDENCIAIS, JSON.stringify({ login, pin }));

/** Pergunta ao servidor quem está usando e guarda a resposta, para o aplicativo abrir sem internet. */
export async function conferirUsuario(): Promise<Eu> {
  const eu = await get<Eu>("/eu");
  await SecureStore.setItemAsync(USUARIO, JSON.stringify(eu));
  return eu;
}

/** O último usuário deste telefone. null = nunca entrou, saiu ou teve o PIN recusado. id 0 = só o nome é conhecido (veio do PIN guardado). */
export async function ultimoUsuario(): Promise<Eu | null> {
  if (!(await temAcesso())) return null;
  for (const chave of [USUARIO, CREDENCIAIS]) {
    try {
      const u = JSON.parse((await SecureStore.getItemAsync(chave)) ?? "null");
      if (u?.login) return { id: u.id ?? 0, login: u.login, master: !!u.master };
    } catch { /* tenta o próximo */ }
  }
  return { id: 0, login: "", master: false };
}

export async function sair(): Promise<void> {
  try { await bruto("/logout", { method: "POST", json: {}, prazo: 8000 }); } catch { /* sai do mesmo jeito */ }
  await esquecer(); // sair de verdade: não entra mais sozinho
}

// ─── Contas em PDF ───────────────────────────────────────────────────────────

export const TAMANHO_MAX_PDF = 10 * 1024 * 1024;
async function enviarFatura(arquivo: File, senha: string | undefined, salvar: boolean): Promise<FaturaLida> {
  if (arquivo.size > TAMANHO_MAX_PDF) throw new Falhou(413, "O arquivo tem mais de 10 MB. A conta em PDF costuma ter menos de 1 MB.");
  try {
    await arquivo.bytes(); // um arquivo que não abre pareceria falta de internet
  } catch {
    throw new Falhou(422, "Não consegui abrir o arquivo no telefone. Se ele está na nuvem, baixe antes e escolha de novo.");
  }
  if (salvar) await escolherEndereco(); // como não repete sozinho, já sai pelo endereço certo
  return pedir<FaturaLida>("/faturas", {
    method: "POST", prazo: 90_000, repete: !salvar,
    corpo: () => {
      const f = new FormData();
      f.append("arquivo", arquivo, arquivo.name || "conta.pdf");
      if (senha) f.append("senha", senha);
      if (!salvar) f.append("salvar", "false");
      return f;
    },
  });
}

// O servidor antigo (sem depois_de e ids) devolve os últimos avisos: aqui ficam só os pedidos, na ordem combinada.
async function avisosFiltrados(q: string, vale: (id: number) => boolean): Promise<RespostaAvisos> {
  const r = await get<RespostaAvisos>(`/alertas?${q}&limite=200`);
  return {
    ...r, banco_id: r.banco_id ?? "", maior_id: r.maior_id ?? Math.max(0, ...r.alertas.map((a) => a.id)),
    alertas: r.alertas.filter((a) => vale(a.id)).sort((a, b) => a.id - b.id),
  };
}

export const api = {
  acesso: () => get<{ primeiro_acesso: boolean; master: string | null }>("/acesso"),
  /** Cria o primeiro usuário com o código do terminal do servidor. Depois, chame entrar(master, pin). */
  primeiroUsuario: (codigo: string, senha: string) => post("/primeiro-usuario", { codigo, senha }),
  trocarPin: (atual: string, senha: string) => post("/eu/senha", { atual, senha }),
  current: () => get<Leitura>("/current"),
  curva:   (dia: string, pontos = 600, fim = dia) =>
    get<Historico>(`/history?${new URLSearchParams({ start: dia, end: `${fim} 23:59:59`, pontos: String(pontos) })}`),
  resumo:  (dia?: string) => get<Resumo>(`/summary${dia ? `?day=${dia}` : ""}`),
  usina:   () => get<Usina>("/usina"),
  diario:  (dias = 30) => get<{ dias: DiaGeracao[] }>(`/diario?dias=${dias}`),
  /** Nascer, pôr e sol firme de hoje. As telas usam src/sol.ts, que guarda a resposta. */
  sol:     () => get<Sol>("/sol"),

  faturas: () => get<FaturasResumo>("/faturas"),
  /** Só lê o PDF e devolve o que achou; nada é gravado. Falhou.status: 423 = pede (ou recusou) a senha, 422 = não é uma conta legível, 413 = grande demais. */
  lerFatura: (arquivo: File, senha?: string) => enviarFatura(arquivo, senha, false),
  /** Lê e grava. Não repete sozinho se a rede cair no meio; mandar de novo não duplica a conta. */
  salvarFatura: (arquivo: File, senha?: string) => enviarFatura(arquivo, senha, true),
  excluirFatura: (uc: string, referencia: string) => apagar<{ ok: boolean }>(`/faturas/${encodeURIComponent(uc)}/${encodeURIComponent(referencia)}`),

  avisos:  () => get<RespostaAvisos>("/alertas?limite=50"),
  contarAvisos: () => get<{ count: number }>("/alertas/count"),
  /** Marca como lidos só estes avisos. */
  lerAviso: (ids: number[]) => post<{ updated: number }>("/alertas/lido", { ids }),
  lerTodosAvisos: () => post<{ updated: number }>("/alertas/lidos-todos"),
  avisosRecentes: (limite: number) => get<RespostaAvisos>(`/alertas?limite=${limite}`),
  /** Os que o servidor ainda não encerrou: no máximo um de cada tipo. */
  avisosAbertos: () => get<RespostaAvisos>("/alertas?apenas_ativos=true&limite=50"),
  naoLidosAtivos: () => get<RespostaAvisos>("/alertas?apenas_nao_lidos=true&apenas_ativos=true&limite=10"),
  /** Os avisos criados depois deste id, do mais antigo ao mais novo, até 200 por vez (lidos e resolvidos também vêm). */
  avisosDepoisDe: (id: number) => avisosFiltrados(`depois_de=${id}`, (x) => x > id),
  /** Estes avisos, como estão agora. De 50 em 50, o máximo do servidor. */
  avisosPorIds: async (ids: number[]): Promise<AvisoServidor[]> => {
    const achados: AvisoServidor[] = [];
    for (let i = 0; i < ids.length; i += 50) {
      const parte = ids.slice(i, i + 50);
      achados.push(...(await avisosFiltrados(`ids=${parte.join(",")}`, (x) => parte.includes(x))).alertas);
    }
    return achados;
  },

  logs: (f: { nivel?: NivelLog | ""; source?: string; busca?: string; limite?: number; desde?: string; ate?: string }) => {
    const q = new URLSearchParams();
    if (f.nivel) q.set("nivel", f.nivel);
    if (f.source) q.set("source", f.source);
    if (f.busca) q.set("busca", f.busca);
    if (f.desde) q.set("desde", f.desde);
    if (f.ate) q.set("ate", f.ate);
    q.set("limite", String(f.limite ?? 200));
    return get<Logs>(`/logs?${q}`);
  },
  logsStats: () => get<LogsStats>("/logs/stats"),
  /** Apaga os logs com mais de `dias` dias. */
  limparLogs: (dias = 7) => apagar<{ deleted: number; kept_days: number }>(`/logs/purge?keep_days=${dias}`),

  usuarios: () => get<{ usuarios: Usuario[] }>("/usuarios"),
  criarUsuario: (login: string, senha: string) => post("/usuarios", { login, senha }),
  definirPin: (id: number, senha: string) => post(`/usuarios/${id}/senha`, { senha }),
  excluirUsuario: (id: number) => apagar(`/usuarios/${id}`),

  config: () => get<Configuracao>("/config"),
  salvarConfig: (c: Configuracao) => post<unknown>("/config", c),
  testarInversor: (c: Configuracao) => post<{ success: boolean; message: string }>("/test_connection", c),
  testarWs: (c: Configuracao) => post<{ success: boolean; message: string }>("/test_ws", c),
  testarTelegram: () => post<{ ok: boolean; message: string }>("/telegram/test"),
  ping: () => get<{ status: string; server_time: string }>("/ping"),
};
