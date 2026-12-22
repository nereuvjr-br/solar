// Ganchos que buscam os dados e os mantêm atualizados: um por consulta (useDados) e o tempo real da usina (useLeitura).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { api, aoMudarConexao, aoMudarEndereco, baseUrl, cookieSalvo, Falhou, semConexao, SemSessao } from "./api";
import { guardarCopia, horaDaCopia, lerCopia } from "./cache";
import type { Leitura } from "./tipos";

interface Estado<T> { chave: string; dados: T | null; em: number | null; velho: boolean; erro: string | null; carregando: boolean }
const VAZIO = { dados: null, em: null, velho: false, erro: null, carregando: true };
const ESPERA_COPIA = 4000; // se a resposta demora mais que isto, a cópia aparece enquanto ela não chega

/**
 * Busca ao abrir, a cada `cadaMs`, ao voltar para o aplicativo e quando a rede volta.
 * `chave` é o nome da consulta, com tudo o que a muda ("diario-30"): ao trocar de chave, os dados antigos somem, a busca é refeita e
 * uma resposta atrasada da chave anterior é ignorada. Com chave, a última resposta fica guardada no telefone e aparece se a busca
 * falhar; passe guardar = false quando não vale a pena (busca por texto, por exemplo).
 * `quando` ("hoje às 14:32") só vem preenchido se os dados na tela são antigos porque a última busca falhou: use CopiaDe (ui.tsx).
 * `carregando` acompanha a primeira busca e as pedidas por `recarregar`, não as automáticas.
 */
export function useDados<T>(buscar: () => Promise<T>, cadaMs = 0, chave = "", guardar = chave !== "") {
  const [estado, setEstado] = useState<Estado<T>>({ ...VAZIO, chave });
  const fn = useRef(buscar);
  fn.current = buscar;
  const atual = useRef<string | null>(null); // a chave em uso; null = a tela fechou
  const pedido = useRef(0), aceito = useRef(0), falhou = useRef(false);

  const buscarAgora = useCallback(async (pedida: boolean) => {
    if (atual.current !== chave) return;
    const n = ++pedido.current;
    const vale = () => atual.current === chave && n > aceito.current; // não veio depois de uma mais nova, nem de outra chave
    const mudar = (novo: Partial<Estado<T>>, copia?: Estado<T> | null) => setEstado((a) => {
      const b: Estado<T> = a.chave === chave ? a : { ...VAZIO, chave };
      return { ...b, ...(b.dados === null ? copia : null), ...novo };
    });
    const daCopia = (): Estado<T> | null => {
      const c = guardar ? lerCopia<T>(chave) : null;
      return c ? { ...VAZIO, chave, dados: c.dados, em: c.em, velho: true } : null;
    };
    if (pedida) mudar({ carregando: true });
    const espera = guardar ? setTimeout(() => { if (vale()) mudar({}, daCopia()); }, ESPERA_COPIA) : undefined;
    try {
      const dados = await fn.current();
      if (!vale()) return;
      aceito.current = n;
      falhou.current = false;
      setEstado({ chave, dados, em: Date.now(), velho: false, erro: null, carregando: false });
      if (guardar) guardarCopia(chave, dados);
    } catch (e) {
      if (!vale() || e instanceof SemSessao) return; // sem sessão, o aplicativo já vai para "Entrar"
      falhou.current = true;
      mudar({ velho: true, carregando: false, erro: e instanceof Falhou ? e.message : "Não deu certo. Tente de novo." }, daCopia());
    } finally {
      clearTimeout(espera);
    }
  }, [chave, guardar]);

  useEffect(() => {
    atual.current = chave;
    setEstado((a) => (a.chave === chave ? a : { ...VAZIO, chave }));
    void buscarAgora(false);
    const t = cadaMs ? setInterval(() => void buscarAgora(false), cadaMs) : null;
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") void buscarAgora(false); });
    const fim = aoMudarEndereco(() => void buscarAgora(false));
    const fimRede = aoMudarConexao(() => { if (!semConexao() && falhou.current) void buscarAgora(false); });
    return () => { atual.current = null; if (t) clearInterval(t); sub.remove(); fim(); fimRede(); };
  }, [buscarAgora, cadaMs, chave]);

  const recarregar = useCallback(() => buscarAgora(true), [buscarAgora]);
  const e = estado.chave === chave ? estado : { ...VAZIO, chave };
  return { dados: e.dados as T | null, erro: e.erro, carregando: e.carregando, recarregar, em: e.em, quando: e.velho && e.em ? horaDaCopia(e.em) : null };
}

/** true quando o servidor não respondeu à última chamada (a faixa "Sem conexão"). */
export const useSemConexao = (): boolean => useSyncExternalStore(aoMudarConexao, semConexao);

export type Conexao = "conectando" | "ao vivo" | "sem conexão";
const ms = (ts: string) => Date.parse(ts.replace(" ", "T"));

/**
 * A leitura da API traz a idade (delta_s) no momento em que chegou (`em`); a do tempo real só vale se for mais nova.
 * Sem resposta nova, a leitura envelhece na tela em vez de continuar parecendo atual.
 */
export function juntar(ws: Leitura | null, rest: Leitura | null, em: number | null, agora = Date.now()): Leitura | null {
  const nova = ws?.timestamp && (!rest || ws.timestamp > rest.timestamp) ? ws : null;
  if (!rest && !nova) return null;
  const idade = rest
    ? (rest.delta_s ?? 0) + Math.max(agora - (em ?? agora), 0) / 1000 - (nova ? (ms(nova.timestamp) - ms(rest.timestamp)) / 1000 : 0)
    : (agora - ms(nova!.timestamp)) / 1000;
  const delta_s = Math.max(Math.round(idade), 0);
  return { ...rest, ...nova, delta_s, online: delta_s <= 120 } as Leitura;
}

const SESSAO_ENCERRADA = 4401;
const SEM_NOTICIA_MS = 90_000;

/**
 * A leitura mais recente do inversor: WebSocket (a cada 2 s) com a API de reserva (a cada 30 s).
 * `quando` preenchido = o telefone está há mais de 90 s sem notícia do servidor e `d` é a última leitura conhecida: mostre CopiaDe e
 * não diga que a usina parou (quem está sem notícia é o telefone).
 */
export function useLeitura() {
  const { dados: rest, em, erro, carregando, recarregar } = useDados(api.current, 30_000, "current");
  const [ws, setWs] = useState<{ d: Leitura; em: number } | null>(null);
  const [conexao, setConexao] = useState<Conexao>("conectando");
  const [, passar] = useState(0);
  useEffect(() => { const t = setInterval(() => passar((n) => n + 1), 15_000); return () => clearInterval(t); }, []); // a idade anda sozinha

  const falhando = erro !== null; // a API parou ou voltou: refaz a conexão ao vivo, que pode ter morrido sem avisar
  useEffect(() => {
    let vivo = true;
    let vez = 0;
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const fechar = () => { vez++; if (timer) clearTimeout(timer); timer = null; const s = socket; socket = null; s?.close(); };
    const abrir = async () => {
      fechar();
      if (!vivo) return;
      const minha = vez;
      setConexao("conectando");
      const cookie = await cookieSalvo().catch(() => null);
      if (!vivo || minha !== vez) return; // a tela fechou, ou outra abertura começou, enquanto lia o cofre
      const url = `${baseUrl().replace(/^http/, "ws")}/ws/dashboard`;
      // o React Native aceita um terceiro argumento com os cabeçalhos (o tipo padrão não o conhece)
      const s: WebSocket = new (WebSocket as unknown as new (u: string, p?: string[], o?: object) => WebSocket)(url, undefined, cookie ? { headers: { Cookie: cookie } } : undefined);
      socket = s;
      s.onopen = () => { if (vivo && socket === s) setConexao("ao vivo"); };
      s.onmessage = (ev) => {
        if (!vivo || socket !== s) return;
        try {
          const m = JSON.parse(String(ev.data));
          if (m.type === "telemetry" && m.payload) { setWs({ d: m.payload as Leitura, em: Date.now() }); setConexao("ao vivo"); }
        } catch { /* ignora */ }
      };
      s.onclose = (ev) => {
        if (!vivo || socket !== s) return;
        setConexao("sem conexão");
        const denovo = () => { if (vivo && socket === s) timer = setTimeout(() => void abrir(), 3000); };
        if (ev.code === SESSAO_ENCERRADA) void recarregar().then(denovo); // a API responde 401 e o aplicativo entra de novo ou pede o PIN
        else denovo();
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
  }, [recarregar, falhando]);

  const agora = Date.now();
  const visto = Math.max(em ?? 0, ws?.em ?? 0); // a última vez que o servidor contou algo
  const d = rest || erro ? juntar(ws?.d ?? null, rest, em, agora) : null; // a idade certa vem da API: espera por ela
  return { d, conexao, recarregar, carregando, erro, quando: d && agora - visto > SEM_NOTICIA_MS ? horaDaCopia(visto) : null };
}
