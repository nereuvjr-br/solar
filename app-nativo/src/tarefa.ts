// Os avisos no celular, com o aplicativo aberto ou fechado.
// O servidor é quem enxerga a usina 24 horas e grava os avisos (/alertas). Aqui o telefone só pergunta "tem aviso novo?" e,
// se tiver, mostra uma notificação. Com o aplicativo aberto a pergunta é de minuto em minuto; fechado, o Android a faz sozinho
// numa tarefa em segundo plano (WorkManager), no mínimo a cada 15 minutos: não é instantâneo, e o Android pode adiar mais
// quando a bateria está fraca ou o aplicativo está restrito.
// As regras (o que mostrar, trocar, repetir ou calar) estão em regrasAvisos.ts; aqui ficam a rede, o cofre e as notificações.
import * as BackgroundTask from "expo-background-task";
import * as SecureStore from "expo-secure-store";
import * as TaskManager from "expo-task-manager";

import { api, comTempo, escolherEndereco, Falhou, SemSessao, temAcesso } from "./api";
import { mostrar, podeNotificar, tirar } from "./notificar";
import {
  acaoResumo, adotar, aposFalha, chaveDe, decidir, fechar, INICIO, marcaMudou, marcar, pedirEntrada, PREFERENCIAS, recomecar, resumoDevido, trocouBanco,
  type Acao, type Decisao, type Estado, type Preferencias,
} from "./regrasAvisos";
import { buscarSol, janelaDoSol, solSalvo } from "./sol";
import type { AvisoServidor } from "./tipos";

const NOME = "avisos-em-segundo-plano";
const ESTADO = "estado-avisos"; // o que este telefone já mostrou
const PREFS = "preferencias-avisos";
const ANTIGO = "ultimo-aviso-visto"; // até a versão 2.0.2 só se guardava o maior id visto

// ─── O que fica guardado no telefone ─────────────────────────────────────────

async function lerJson<T>(chave: string): Promise<Partial<T> | null> {
  const t = await SecureStore.getItemAsync(chave);
  try { return t ? JSON.parse(t) : null; } catch { return null; }
}
const guardar = (e: Estado) => SecureStore.setItemAsync(ESTADO, JSON.stringify(e));

/** null = este telefone ainda não checou nada (nunca entrou, ou saiu). */
async function lerEstado(): Promise<Estado | null> {
  const e = await lerJson<Estado>(ESTADO);
  if (e) return { ...INICIO, ...e };
  const antigo = await SecureStore.getItemAsync(ANTIGO);
  if (antigo === null) return null;
  // veio da versão 2.0.2: os avisos até este id já tocaram
  const novo = { ...INICIO, inicio: false, migrar: true, visto: Number(antigo) || 0 };
  await guardar(novo);
  await SecureStore.deleteItemAsync(ANTIGO);
  return novo;
}

export const lerPreferencias = async (): Promise<Preferencias> => ({ ...PREFERENCIAS, ...(await lerJson<Preferencias>(PREFS)) });
export const guardarPreferencias = (p: Preferencias) => SecureStore.setItemAsync(PREFS, JSON.stringify(p));

/** A última checagem que deu certo e a última tentativa (0 = nenhuma), para a tela "Avisos no celular". */
export async function ultimaChecagem(): Promise<{ ultima: number; tentativa: number }> {
  const e = await lerJson<Estado>(ESTADO);
  return { ultima: e?.ultima ?? 0, tentativa: e?.tentativa ?? 0 };
}

// ─── A checagem ──────────────────────────────────────────────────────────────

let geracao = 0; // muda ao sair: uma checagem que estava no meio não mostra nem guarda mais nada
let desligada = false;
let fila: Promise<unknown> = Promise.resolve(); // um de cada vez: todos leem e gravam o mesmo estado
function naFila<T>(f: () => Promise<T>): Promise<T> {
  const p = fila.then(f);
  fila = p.catch(() => {});
  return p;
}
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** O telefone tem internet? É o mesmo endereço em que o Android confere: não envia nada. Um login de hotel não responde 204. */
async function temInternet(): Promise<boolean> {
  try { return (await comTempo("https://connectivitycheck.gstatic.com/generate_204", 6000)).r.status === 204; } catch { return false; }
}

interface Lote { e: Estado; novos: AvisoServidor[]; conhecidos: AvisoServidor[]; banco: string; maior: number }
async function buscar(e: Estado): Promise<Lote> {
  const acompanhados = async () => {
    const ids = new Set([...e.mostrados.map((m) => m.id), ...e.pendentes, e.marca?.id ?? e.visto].filter((id) => id > 0));
    return ids.size ? api.avisosPorIds([...ids]) : [];
  };
  if (e.migrar) e = adotar(e, (await api.avisosAbertos()).alertas, new Date());
  if (!e.inicio) {
    const novos: AvisoServidor[] = [];
    for (;;) {
      const r = await api.avisosDepoisDe(novos.at(-1)?.id ?? e.visto);
      novos.push(...r.alertas);
      if (trocouBanco(e, r)) break;
      if (r.alertas.length < 200 || novos.length >= 2000) {
        const conhecidos = await acompanhados();
        if (marcaMudou(e, conhecidos)) break;
        return { e: marcar(e, [...conhecidos, ...novos]), novos, conhecidos, banco: r.banco_id, maior: r.maior_id };
      }
    }
    for (const m of e.mostrados) if (m.aberto) await tirar(chaveDe(m.id)); // eram do banco antigo
    e = recomecar(e);
  }
  const r = await api.avisosRecentes(500);
  return { e: marcar({ ...e, marca: undefined }, r.alertas), novos: r.alertas.filter((a) => !a.resolved), conhecidos: await acompanhados(), banco: r.banco_id ?? "", maior: Math.max(r.maior_id ?? 0, ...r.alertas.map((a) => a.id)) };
}

async function verificar(): Promise<number> {
  const minha = geracao, vale = () => minha === geracao;
  let mostradas = 0;
  /** Guarda a cada notificação: se o Android fechar o aplicativo no meio, o que já tocou não toca de novo. */
  const executar = async (d: Decisao): Promise<Estado> => {
    const falharam: Acao[] = [];
    let e = d.base;
    for (const [i, a] of d.acoes.entries()) {
      if (i > 3) await esperar(300); // o Android descarta notificações trocadas depressa demais
      if (!vale()) return e;
      if (!(a.tirar ? await tirar(a.chave) : await mostrar(a))) { falharam.push(a); continue; }
      if (!a.tirar) mostradas++;
      e = a.depois(e);
      if (vale()) await guardar(e);
    }
    e = fechar(e, d, falharam);
    if (vale()) await guardar(e);
    return e;
  };

  const prefs = await lerPreferencias();
  let e = await lerEstado();
  if (!(await temAcesso())) { // nunca entrou, ou o servidor recusou o PIN (quem sai apaga também o estado)
    if (e) await executar(pedirEntrada(e, new Date(), prefs));
    return mostradas;
  }
  e ??= INICIO;
  if (e.pediuEntrar) { // entrou de novo: avisa do que está aberto agora
    await tirar("entrar");
    e = recomecar(e);
  }

  let lote: Lote;
  try {
    lote = await buscar(e);
  } catch (erro) {
    if (!vale()) return 0;
    if (erro instanceof SemSessao) {
      if (!(await temAcesso())) await executar(pedirEntrada(e, new Date(), prefs));
      return mostradas;
    }
    if (!(erro instanceof Falhou)) throw erro;
    // sem internet no telefone não dá para saber do servidor: não conta como falha dele
    if (erro.status === 0 && !(await temInternet())) { if (vale()) await guardar({ ...e, tentativa: Date.now() }); } else await executar(aposFalha(e, new Date(), prefs));
    throw erro;
  }
  await buscarSol();
  const janela = janelaDoSol(solSalvo());
  if (!vale()) return 0;
  e = await executar(decidir({ ...lote, estado: lote.e, agora: new Date(), janela, prefs }));

  const hoje = resumoDevido(e, new Date(), janela, prefs);
  if (hoje && vale() && (await podeNotificar())) {
    try {
      const r = await api.resumo(hoje);
      if (!r.total_leituras || r.kwh_dia == null) { if (vale()) await guardar({ ...e, resumo: hoje }); } // sem dados do dia, não há o que contar
      else {
        const [usina, faturas] = await Promise.all([api.usina().catch(() => null), api.faturas().catch(() => null)]);
        await executar({ base: e, ate: null, acoes: [acaoResumo(hoje, { kwh: r.kwh_dia, previsto: usina?.previsto_dia_kwh, porKwh: faturas?.economia_por_kwh })] });
      }
    } catch { /* tenta de novo na próxima checagem */ }
  }
  return mostradas;
}

let andando: Promise<number> | null = null;
/** Pergunta ao servidor e mostra o que for preciso. Devolve quantas notificações apareceram. Uma checagem por vez. */
export function verificarAvisos(): Promise<number> {
  if (desligada) return Promise.resolve(0);
  if (andando) return andando;
  const p = naFila(verificar).finally(() => { if (andando === p) andando = null; });
  return (andando = p);
}

/** A pessoa marcou como lido neste telefone: os lembretes destes avisos param. Marcar no site, ou em outro telefone, não para os daqui. */
export function pararLembretes(ids: number[]): Promise<void> {
  return naFila(async () => {
    const e = await lerEstado();
    if (e && !desligada) await guardar({ ...e, mostrados: e.mostrados.map((m) => (ids.includes(m.id) ? { ...m, ciente: true } : m)) });
  });
}

/** Os avisos que este telefone não repete mais, porque a pessoa marcou como lido aqui. */
export const semLembrete = async (): Promise<number[]> => ((await lerJson<Estado>(ESTADO))?.mostrados ?? []).filter((m) => m.ciente).map((m) => m.id);

TaskManager.defineTask(NOME, async () => {
  try {
    await escolherEndereco();
    await verificarAvisos();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Liga a checagem com o aplicativo fechado (a cada 15 minutos, o mínimo do Android). */
export async function ligarTarefa(): Promise<void> {
  desligada = false;
  try {
    if (!(await TaskManager.isTaskRegisteredAsync(NOME))) await BackgroundTask.registerTaskAsync(NOME, { minimumInterval: 15 });
  } catch { /* sem a tarefa, os avisos só chegam com o aplicativo aberto */ }
}

/** Ao sair da conta: para a tarefa e esquece o que já foi mostrado. As preferências ficam: são do telefone. */
export async function desligarTarefa(): Promise<void> {
  desligada = true;
  geracao++;
  andando = null;
  try { if (await TaskManager.isTaskRegisteredAsync(NOME)) await BackgroundTask.unregisterTaskAsync(NOME); } catch { /* ok */ }
  await SecureStore.deleteItemAsync(ESTADO);
  await SecureStore.deleteItemAsync(ANTIGO);
}
