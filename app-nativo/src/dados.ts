// Ganchos que buscam os dados e os mantêm atualizados: um por consulta (useDados) e o tempo real da usina (useLeitura).
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { api, baseUrl, cookieSalvo, Falhou, SemSessao, aoMudarEndereco } from "./api";
import type { Leitura } from "./tipos";

export function useDados<T>(buscar: () => Promise<T>, cadaMs = 0) {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const fn = useRef(buscar);
  fn.current = buscar;

  const recarregar = useCallback(async () => {
    try {
      setDados(await fn.current());
      setErro(null);
    } catch (e) {
      if (e instanceof SemSessao) return;
      setErro(e instanceof Falhou ? e.message : "Não deu certo. Tente de novo.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void recarregar();
    const t = cadaMs ? setInterval(() => void recarregar(), cadaMs) : null;
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") void recarregar(); });
    const fim = aoMudarEndereco(() => void recarregar());
    return () => { if (t) clearInterval(t); sub.remove(); fim(); };
  }, [recarregar, cadaMs]);

  return { dados, erro, carregando, recarregar };
}

export type Conexao = "conectando" | "ao vivo" | "sem conexão";
const ms = (ts: string) => Date.parse(ts.replace(" ", "T"));

/** A leitura da API traz a idade (delta_s); a do tempo real só vale se for mais nova. */
function juntar(ws: Leitura | null, rest: Leitura | null): Leitura | null {
  if (!rest) return ws;
  if (!ws?.timestamp || ws.timestamp <= rest.timestamp) return rest;
  const adiantado = (ms(ws.timestamp) - ms(rest.timestamp)) / 1000;
  return { ...rest, ...ws, delta_s: Math.max((rest.delta_s ?? 0) - adiantado, 0) };
}

const SESSAO_ENCERRADA = 4401;

/** A leitura mais recente do inversor: WebSocket (a cada 2 s) com a API de reserva (a cada 30 s). */
export function useLeitura() {
  const { dados: rest, recarregar } = useDados(api.current, 30_000);
  const [ws, setWs] = useState<Leitura | null>(null);
  const [conexao, setConexao] = useState<Conexao>("conectando");

  useEffect(() => {
    let vivo = true;
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const fechar = () => { if (timer) clearTimeout(timer); timer = null; socket?.close(); socket = null; };
    const abrir = async () => {
      fechar();
      if (!vivo) return;
      setConexao("conectando");
      const cookie = await cookieSalvo();
      const url = `${baseUrl().replace(/^http/, "ws")}/ws/dashboard`;
      // o React Native aceita um terceiro argumento com os cabeçalhos (o tipo padrão não o conhece)
      const s: WebSocket = new (WebSocket as unknown as new (u: string, p?: string[], o?: object) => WebSocket)(url, undefined, cookie ? { headers: { Cookie: cookie } } : undefined);
      socket = s;
      s.onopen = () => vivo && setConexao("ao vivo");
      s.onmessage = (ev) => {
        try {
          const m = JSON.parse(String(ev.data));
          if (m.type === "telemetry" && m.payload) { setWs(m.payload as Leitura); setConexao("ao vivo"); }
        } catch { /* ignora */ }
      };
      s.onclose = (ev) => {
        if (!vivo || socket !== s) return;
        setConexao("sem conexão");
        if (ev.code === SESSAO_ENCERRADA) { void recarregar(); return; } // a API responde 401 e o app volta para "Entrar"
        timer = setTimeout(() => void abrir(), 3000);
      };
      s.onerror = () => s.close();
    };

    void abrir();
    const sub = AppState.addEventListener("change", (estado) => {
      if (estado === "active") void abrir();
      else fechar(); // em segundo plano não gasta bateria
    });
    const fim = aoMudarEndereco(() => void abrir());
    return () => { vivo = false; fechar(); sub.remove(); fim(); };
  }, [recarregar]);

  return { d: juntar(ws, rest), conexao };
}
