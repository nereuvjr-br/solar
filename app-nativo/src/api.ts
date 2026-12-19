// A conversa com o servidor. Dois endereços para a mesma usina: na rede de casa (http, rápido) e pela internet (https,
// Cloudflare). O aplicativo testa o de casa ao abrir e sempre que uma chamada falha, e usa o que responder.
// A sessão (cookie "sessao", 30 dias) fica no cofre do telefone (SecureStore). 401 = a sessão acabou: volta para "Entrar".
import * as SecureStore from "expo-secure-store";

import { LOCAL, SERVIDOR } from "./config";
import type { AvisoServidor, Configuracao, DiaGeracao, Eu, FaturasResumo, Historico, Leitura, Logs, LogsStats, NivelLog, Resumo, Usina, Usuario } from "./tipos";

const COOKIE = "sessao-cookie";
// O usuário e o PIN ficam no cofre do telefone (Android Keystore) para entrar de novo sozinho quando a sessão de 30 dias acabar.
const CREDENCIAIS = "credenciais";

export type Onde = "casa" | "internet";
let onde: Onde = "internet";
const ouvintes = new Set<() => void>();
export const ondeEstou = (): Onde => onde;
export const baseUrl = (): string => (onde === "casa" ? LOCAL : SERVIDOR);
export const aoMudarEndereco = (f: () => void) => (ouvintes.add(f), () => void ouvintes.delete(f));

let quandoPerderSessao: (() => void) | null = null;
export const aoPerderSessao = (f: (() => void) | null) => { quandoPerderSessao = f; };

export class SemSessao extends Error {}
export class Falhou extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

async function comTempo(url: string, ms: number, init: RequestInit = {}): Promise<Response> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: c.signal });
  } finally {
    clearTimeout(t);
  }
}

/** Testa o endereço de casa (1,5 s): só vale se responder como o nosso servidor. Sem resposta, vai pela internet. */
export async function escolherEndereco(): Promise<Onde> {
  let novo: Onde = "internet";
  if (LOCAL) {
    try {
      const r = await comTempo(`${LOCAL}/api/solar/acesso`, 1500);
      const j = r.ok ? await r.json() : null;
      if (j && "primeiro_acesso" in j) novo = "casa";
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

async function bruto(caminho: string, init: { method?: string; json?: unknown } = {}): Promise<Response> {
  const cookie = await cookieSalvo();
  const headers: Record<string, string> = { accept: "application/json" };
  if (cookie) headers.cookie = cookie;
  if (init.json !== undefined) headers["content-type"] = "application/json";
  return comTempo(`${baseUrl()}/api/solar${caminho}`, 20_000, {
    method: init.method ?? "GET",
    headers,
    body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
    credentials: cookie ? "omit" : "include",
  });
}

/** Entra de novo com o usuário e o PIN guardados. false = não há, ou o PIN mudou (aí volta para a tela "Entrar"). */
let reentrando: Promise<boolean> | null = null;
function reentrar(): Promise<boolean> {
  reentrando ??= (async () => {
    try {
      const c = await SecureStore.getItemAsync(CREDENCIAIS);
      if (!c) return false;
      const { login, pin } = JSON.parse(c) as { login: string; pin: string };
      await entrar(login, pin, false);
      return true;
    } catch (e) {
      if (e instanceof Falhou && e.status >= 400 && e.status < 500 && e.status !== 429) await SecureStore.deleteItemAsync(CREDENCIAIS); // o PIN não vale mais
      return false;
    } finally {
      setTimeout(() => { reentrando = null; }, 2000);
    }
  })();
  return reentrando;
}

async function pedir<T>(caminho: string, init: { method?: string; json?: unknown } = {}, jaReentrou = false): Promise<T> {
  let r: Response;
  try {
    r = await bruto(caminho, init);
  } catch {
    // sem resposta: pode ter saído de casa (ou voltado): testa os dois endereços e tenta uma vez mais
    await escolherEndereco();
    try {
      r = await bruto(caminho, init);
    } catch {
      throw new Falhou(0, "Sem conexão com o servidor. Confira a internet do telefone.");
    }
  }
  const corpo = await r.json().catch(() => null);
  if (r.status === 401 && !caminho.startsWith("/login")) {
    if (!jaReentrou && (await reentrar())) return pedir<T>(caminho, init, true);
    await guardarCookie(null);
    quandoPerderSessao?.();
    throw new SemSessao("a sessão acabou");
  }
  if (!r.ok) throw new Falhou(r.status, typeof corpo?.detail === "string" ? corpo.detail : `Erro ${r.status} ao falar com o servidor.`);
  return corpo as T;
}

const get = <T>(c: string) => pedir<T>(c);
const post = <T>(c: string, json: unknown = {}) => pedir<T>(c, { method: "POST", json });
const apagar = <T>(c: string) => pedir<T>(c, { method: "DELETE" });

export async function entrar(login: string, pin: string, lembrar = true): Promise<void> {
  await guardarCookie(null);
  let r: Response;
  try {
    r = await comTempo(`${baseUrl()}/api/solar/login`, 20_000, {
      method: "POST", headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ login, senha: pin }), credentials: "include",
    });
  } catch {
    throw new Falhou(0, "Sem conexão com o servidor. Confira a internet do telefone.");
  }
  const corpo = await r.json().catch(() => null);
  if (!r.ok) throw new Falhou(r.status, typeof corpo?.detail === "string" ? corpo.detail : "Usuário ou PIN incorretos.");
  const achou = /sessao=[^;,\s]+/.exec(r.headers.get("set-cookie") ?? "");
  if (achou) await guardarCookie(achou[0]); // sem ele, o Android guarda o cookie sozinho (credentials: "include")
  if (lembrar) await SecureStore.setItemAsync(CREDENCIAIS, JSON.stringify({ login, pin }));
}

/** Depois de trocar o PIN, o aplicativo passa a guardar o novo (a troca encerra as outras sessões, não esta). */
export const guardarPin = (login: string, pin: string) => SecureStore.setItemAsync(CREDENCIAIS, JSON.stringify({ login, pin }));

export async function sair(): Promise<void> {
  try { await post("/logout"); } catch { /* sai do mesmo jeito */ }
  await guardarCookie(null);
  await SecureStore.deleteItemAsync(CREDENCIAIS); // sair de verdade: não entra mais sozinho
}

export const api = {
  eu:      () => get<Eu>("/eu"),
  trocarPin: (atual: string, senha: string) => post("/eu/senha", { atual, senha }),
  current: () => get<Leitura>("/current"),
  curva:   (dia: string, pontos = 600, fim = dia) =>
    get<Historico>(`/history?${new URLSearchParams({ start: dia, end: `${fim} 23:59:59`, pontos: String(pontos) })}`),
  resumo:  (dia?: string) => get<Resumo>(`/summary${dia ? `?day=${dia}` : ""}`),
  usina:   () => get<Usina>("/usina"),
  diario:  (dias = 30) => get<{ dias: DiaGeracao[] }>(`/diario?dias=${dias}`),
  faturas: () => get<FaturasResumo>("/faturas"),
  avisos:  () => get<{ alertas: AvisoServidor[]; total_nao_lidos: number }>("/alertas?limite=50"),
  contarAvisos: () => get<{ count: number }>("/alertas/count"),
  lerTodosAvisos: () => post("/alertas/lidos-todos"),
  avisosRecentes: (limite: number) => get<{ alertas: AvisoServidor[]; total_nao_lidos: number }>(`/alertas?limite=${limite}`),
  naoLidosAtivos: () => get<{ alertas: AvisoServidor[]; total_nao_lidos: number }>("/alertas?apenas_nao_lidos=true&apenas_ativos=true&limite=10"),

  logs: (f: { nivel?: NivelLog | ""; source?: string; busca?: string; limite?: number }) => {
    const q = new URLSearchParams();
    if (f.nivel) q.set("nivel", f.nivel);
    if (f.source) q.set("source", f.source);
    if (f.busca) q.set("busca", f.busca);
    q.set("limite", String(f.limite ?? 200));
    return get<Logs>(`/logs?${q}`);
  },
  logsStats: () => get<LogsStats>("/logs/stats"),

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
