// A fila das contas em PDF. Cada arquivo é lido no servidor sem gravar nada; a pessoa confere e só então as contas são guardadas.
// A fila mora fora da tela: trocar de aba ou ficar sem internet não perde os arquivos escolhidos. Some quando o aplicativo fecha.
import type { File } from "expo-file-system";

import { api, Falhou, SemSessao } from "./api";
import type { FaturaLida, FaturasResumo } from "./tipos";

type Unidades = FaturasResumo["unidades"] | null;
/** senha = o PDF está trancado; recusada = o servidor não aceita este arquivo; lida = falta a pessoa mandar guardar */
export type EstadoItem = "espera" | "lendo" | "senha" | "recusada" | "lida" | "guardando" | "guardada";
export interface Item {
  id: number;
  arquivo: File;
  estado: EstadoItem;
  lida: FaturaLida | null;
  /** a frase do servidor, quando ele recusa ou pede a senha */
  erro: string | null;
  /** só na memória, até a conta ser guardada */
  senha: string;
  /** a escolha da pessoa; null = ela ainda não mexeu */
  quer: boolean | null;
}
export interface Fila {
  itens: Item[];
  fazendo: "lendo" | "guardando" | null;
  /** por que a leitura ou a gravação parou no meio (sem internet, por exemplo) */
  parou: string | null;
  /** aumenta a cada vez que as contas do servidor podem ter mudado */
  mudancas: number;
}

let fila: Fila = { itens: [], fazendo: null, parou: null, mudancas: 0 };
let proximo = 1;
const ouvintes = new Set<() => void>();
export const filaAtual = (): Fila => fila;
export const aoMudarFila = (f: () => void) => (ouvintes.add(f), () => void ouvintes.delete(f));
function mudar(novo: Partial<Fila>) {
  fila = { ...fila, ...novo };
  ouvintes.forEach((f) => f());
}
const mexer = (id: number, novo: Partial<Item>) => mudar({ itens: fila.itens.map((i) => (i.id === id ? { ...i, ...novo } : i)) });

/** Repetir não adianta: o servidor leu o pedido e recusou este arquivo. Qualquer outra falha é passageira. */
const recusou = (e: unknown): e is Falhou => e instanceof Falhou && [413, 422, 423].includes(e.status);
const motivo = (e: unknown) => (e instanceof SemSessao ? "Foi preciso entrar de novo." : e instanceof Falhou ? e.message : "Não deu certo.");

/** Lê um arquivo. Contas da mesma pessoa costumam ter a mesma senha: tenta a que já abriu outro antes de perguntar. */
async function lerUm(i: Item): Promise<Partial<Item>> {
  try {
    return { lida: await api.lerFatura(i.arquivo, i.senha || undefined), senha: i.senha };
  } catch (e) {
    const outra = fila.itens.find((x) => x.lida && x.senha)?.senha;
    if (i.senha || !outra || !recusou(e) || e.status !== 423) throw e;
    return api.lerFatura(i.arquivo, outra).then((lida) => ({ lida, senha: outra }), (e2) => { throw recusou(e2) ? e : e2; });
  }
}

/** Lê os arquivos que esperam, um por vez. Para no primeiro que não tiver resposta, para não esperar o prazo de todos. */
export async function lerArquivos(): Promise<void> {
  if (fila.fazendo) return;
  mudar({ fazendo: "lendo", parou: null });
  let parou: string | null = null, gravou = false;
  while (!parou) {
    const item = fila.itens.find((x) => x.estado === "espera");
    if (!item) break;
    mexer(item.id, { estado: "lendo", erro: null });
    try {
      const novo = await lerUm(item);
      const jaGravou = novo.lida?.salva !== false; // o servidor antigo não conhece "só ler": já guarda
      gravou ||= jaGravou;
      mexer(item.id, jaGravou ? { lida: novo.lida, estado: "guardada", senha: "" } : { ...novo, estado: "lida" });
      if (item.senha) mudar({ itens: fila.itens.map((x) => (x.estado === "senha" ? { ...x, estado: "espera" } : x)) }); // pode abrir os outros
    } catch (e) {
      if (!fila.itens.some((x) => x.id === item.id)) continue; // a pessoa fechou a lista enquanto este era lido
      if (recusou(e)) mexer(item.id, { estado: e.status === 423 ? "senha" : "recusada", erro: e.message, senha: "" });
      else { mexer(item.id, { estado: "espera" }); parou = motivo(e); }
    }
  }
  mudar({ fazendo: null, parou, mudancas: fila.mudancas + (gravou ? 1 : 0) });
}

export function escolher(arquivos: File[]): Promise<void> {
  mudar({ itens: [...fila.itens, ...arquivos.map((arquivo): Item => ({ id: proximo++, arquivo, estado: "espera", lida: null, erro: null, senha: "", quer: null }))] });
  return lerArquivos();
}

/** Tenta de novo um arquivo recusado, ou um trancado com a senha digitada. */
export function lerDeNovo(id: number, senha = ""): Promise<void> {
  mexer(id, { estado: "espera", senha });
  return lerArquivos();
}

/** Marca ou desmarca contas para guardar. */
export const querer = (ids: number[], quer: boolean) => mudar({ itens: fila.itens.map((i) => (ids.includes(i.id) ? { ...i, quer } : i)) });

/** Esvazia a fila. Enquanto guarda, não: a gravação já saiu do telefone. */
export const limparFila = () => { if (fila.fazendo !== "guardando") mudar({ itens: [], parou: null }); };

/** Guarda estas contas no servidor, uma por vez. Se a rede cair, as que faltam continuam prontas para guardar. */
export async function guardar(ids: number[]): Promise<void> {
  if (fila.fazendo) return;
  mudar({ fazendo: "guardando", parou: null });
  let parou: string | null = null;
  for (const id of ids) {
    const i = fila.itens.find((x) => x.id === id);
    if (parou || i?.estado !== "lida") continue;
    mexer(id, { estado: "guardando" });
    try {
      mexer(id, { lida: await api.salvarFatura(i.arquivo, i.senha || undefined), estado: "guardada", senha: "" });
    } catch (e) {
      if (recusou(e)) mexer(id, { estado: e.status === 423 ? "senha" : "recusada", erro: e.message, senha: "" });
      else { mexer(id, { estado: "lida" }); parou = `${motivo(e)} Toque em Guardar de novo: a conta não fica repetida.`; }
    }
  }
  mudar({ fazendo: null, parou, mudancas: fila.mudancas + 1 }); // mesmo quando falha: o servidor pode ter guardado sem conseguir responder
  if (!parou && fila.itens.some((x) => x.estado === "espera")) await lerArquivos(); // os escolhidos enquanto guardava
}

/** A conta é de uma casa que o painel ainda não tem */
export const casaNova = (i: Item, unidades: Unidades) => !!i.lida?.unidade_nova && !unidades?.some((u) => u.uc === i.lida!.uc);
/** Casa nova só entra se a pessoa disser que sim, menos na primeira vez, quando todas são novas */
export const precisaConfirmar = (i: Item, unidades: Unidades) => casaNova(i, unidades) && unidades?.length !== 0;
export const vaiGuardar = (i: Item, unidades: Unidades) => i.estado === "lida" && (i.quer ?? !precisaConfirmar(i, unidades));
/** Os itens que o interruptor deste muda: numa casa nova, a resposta vale para todas as contas dela */
export const junto = (i: Item, itens: Item[], unidades: Unidades): number[] =>
  precisaConfirmar(i, unidades) ? itens.filter((x) => x.estado === "lida" && x.lida?.uc === i.lida?.uc).map((x) => x.id) : [i.id];
/** O número do arquivo anterior da lista com a mesma casa e o mesmo mês (0 = não há) */
export const repeteQual = (i: Item, itens: Item[]) =>
  1 + itens.slice(0, itens.indexOf(i)).findIndex((x) => x.lida && x.lida.uc === i.lida?.uc && x.lida.referencia === i.lida.referencia);
