// A última resposta de cada consulta, guardada no telefone para mostrar algo quando o servidor não responde. Fica na pasta de
// cache: não vai para o backup do Google e o Android pode apagar se faltar espaço. Some ao tocar em Sair e quando o PIN é recusado.
import { Directory, File, Paths } from "expo-file-system";

import { diaCurto } from "./formato";

export interface Copia<T> { nome: string; em: number; dados: T }

const VALE_MS = 30 * 86_400_000; // depois de 30 dias a cópia só ocupa espaço
const pasta = () => new Directory(Paths.cache, "copias");
const arquivo = (nome: string) => new File(pasta(), `${nome.replace(/[^\w-]+/g, "_").slice(0, 80)}.json`);
let limpou = false;

export function guardarCopia(nome: string, dados: unknown): void {
  try {
    const p = pasta();
    if (!p.exists) p.create({ intermediates: true, idempotent: true });
    arquivo(nome).writeSync(JSON.stringify({ nome, em: Date.now(), dados }));
    if (limpou) return;
    limpou = true; // uma vez por abertura, tira as cópias velhas (cada dia do Histórico tem a sua)
    for (const f of p.list()) if (f instanceof File && Date.now() - (f.lastModified ?? 0) > VALE_MS) f.delete();
  } catch { /* sem a cópia, o resto funciona */ }
}

export function lerCopia<T>(nome: string): Copia<T> | null {
  try {
    const f = arquivo(nome);
    if (!f.exists) return null;
    const c = JSON.parse(f.textSync()) as Copia<T>;
    return c.nome === nome && c.dados != null ? c : null;
  } catch {
    return null; // arquivo pela metade (o telefone desligou no meio): vale como não ter
  }
}

export function apagarCopias(): void {
  try { const p = pasta(); if (p.exists) p.delete(); } catch { /* não havia */ }
}

const dois = (n: number) => String(n).padStart(2, "0");
/** O dia no relógio do telefone: "2026-12-19" */
export const diaDe = (em: number) => { const d = new Date(em); return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`; };

/** A hora da cópia, para a frase "dados de …": "hoje às 14:32" ou "19/12 às 14:32". */
export function horaDaCopia(em: number, agora = Date.now()): string {
  const d = new Date(em);
  return `${diaDe(em) === diaDe(agora) ? "hoje" : diaCurto(diaDe(em))} às ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}
