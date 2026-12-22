// O sol de hoje na usina: quando nasce, quando se põe e entre que horas ele está firme. Quem calcula é o servidor (GET /sol), que
// sabe a posição; o telefone guarda a última resposta, que serve por semanas sem internet (o sol muda 1 ou 2 minutos por dia).
// Sem nenhuma resposta guardada, valem os horários fixos de config.ts.
import { useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";

import { api } from "./api";
import { diaDe, guardarCopia, lerCopia } from "./cache";
import { SOL_ATE, SOL_DAS } from "./config";
import type { Sol } from "./tipos";

/** As horas do dia em número (5,5 = 5h30). certa = false: horários aproximados, ainda sem resposta do servidor. */
export interface Janela { nascer: number; por: number; firmeDas: number; firmeAte: number; certa: boolean }

const COPIA = "sol";
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const numero = (h: string) => Number(h.slice(0, 2)) + Number(h.slice(3, 5)) / 60;
export const horaDe = (d: Date): number => d.getHours() + d.getMinutes() / 60;
const valido = (s: Sol | null | undefined): s is Sol =>
  !!s && [s.nascer, s.por, s.firme_das, s.firme_ate].every((h) => HORA.test(h)) && s.nascer < s.por;

export function janelaDoSol(s: Sol | null): Janela {
  if (!valido(s)) return { nascer: SOL_DAS, por: SOL_ATE + 0.5, firmeDas: SOL_DAS, firmeAte: SOL_ATE, certa: false };
  return { nascer: numero(s.nascer), por: numero(s.por), firmeDas: numero(s.firme_das), firmeAte: numero(s.firme_ate), certa: true };
}

/** O sol já basta para a usina ter de gerar? É a janela estreita, a mesma do site, para os cartões das telas. */
export const solFirme = (j: Janela, agora = new Date()): boolean => horaDe(agora) >= j.firmeDas && horaDe(agora) < j.firmeAte;
/** É dia, do nascer ao pôr? folgaMin alarga a janela dos dois lados (negativo estreita). É a que serve para as notificações. */
export const deDia = (j: Janela, agora = new Date(), folgaMin = 0): boolean =>
  horaDe(agora) >= j.nascer - folgaMin / 60 && horaDe(agora) < j.por + folgaMin / 60;

/** A última resposta guardada, sem usar a rede. null = nunca houve. */
export function solSalvo(): Sol | null {
  const s = lerCopia<Sol>(COPIA)?.dados;
  return valido(s) ? s : null;
}

let falhouEm = 0;
/** O sol de hoje: pergunta ao servidor uma vez por dia e, se ele não responder, usa a última resposta (e só tenta de novo em 10 min). */
export async function buscarSol(): Promise<Sol | null> {
  const c = lerCopia<Sol>(COPIA), agora = Date.now();
  const salvo = c && valido(c.dados) ? c.dados : null;
  if ((salvo && diaDe(c!.em) === diaDe(agora)) || agora - falhouEm < 600_000) return salvo;
  try {
    const s = await api.sol();
    if (!valido(s)) throw new Error("resposta estranha");
    guardarCopia(COPIA, s);
    return s;
  } catch {
    falhouEm = agora;
    return salvo;
  }
}

/** Para as telas: sol = a resposta do servidor ("HH:MM" e a posição arredondada, para o clima); janela = as horas em número. */
export function useSol(): { sol: Sol | null; janela: Janela } {
  const [sol, setSol] = useState<Sol | null>(solSalvo);
  useEffect(() => {
    let vivo = true;
    const ver = () => void buscarSol().then((s) => { if (vivo) setSol(s); });
    ver();
    const sub = AppState.addEventListener("change", (e) => { if (e === "active") ver(); });
    return () => { vivo = false; sub.remove(); };
  }, []);
  return { sol, janela: useMemo(() => janelaDoSol(sol), [sol]) };
}
