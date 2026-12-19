// Configuração (só o master): inversor, coleta, notificações, sistema e o avançado (Modbus). Os campos vêm de uma lista;
// o servidor é quem valida ao salvar.
import { useEffect, useState } from "react";

import { api, Falhou } from "./api";
import type { Configuracao } from "./tipos";
import { Botao, Campo, Cartao, Chave, Mensagem, Opcoes, Tela, Texto, Vazio, Voltar } from "./ui";

type Campo_ = { chave: string; rotulo: string; tipo: "texto" | "num" | "sim" | "segredo"; ajuda?: string };
type Aba = "conexao" | "coleta" | "telegram" | "sistema" | "avancado";

const reg = (nomes: string[]): Campo_[] => nomes.map((n) => ({ chave: n, rotulo: n.toUpperCase(), tipo: "num" }));
const CAMPOS: Record<Aba, Campo_[]> = {
  conexao: [
    { chave: "inverter_ip", rotulo: "IP do datalogger (LSW-3)", tipo: "texto" },
    { chave: "inverter_port", rotulo: "Porta Modbus TCP", tipo: "num" },
    { chave: "logger_sn", rotulo: "Número de série do logger (S/N)", tipo: "num" },
    { chave: "mb_slave_id", rotulo: "Modbus Slave ID", tipo: "num" },
  ],
  coleta: [
    { chave: "intervalo_normal", rotulo: "Intervalo diurno (segundos)", tipo: "num" },
    { chave: "intervalo_noturno", rotulo: "Intervalo noturno (segundos)", tipo: "num" },
    { chave: "ws_enabled", rotulo: "Enviar leituras pelo WebSocket", tipo: "sim" },
    { chave: "ws_server_url", rotulo: "URL do servidor WebSocket", tipo: "texto" },
    { chave: "ws_secret_token", rotulo: "Token de autenticação", tipo: "segredo" },
  ],
  telegram: [
    { chave: "telegram_enabled", rotulo: "Avisos por Telegram", tipo: "sim" },
    { chave: "telegram_bot_token", rotulo: "Bot token", tipo: "segredo" },
    { chave: "telegram_chat_id", rotulo: "Chat ID", tipo: "texto" },
    { chave: "telegram_cooldown_s", rotulo: "Intervalo entre alertas (segundos)", tipo: "num" },
  ],
  sistema: [
    { chave: "system_start_date", rotulo: "Data de início da geração", tipo: "texto", ajuda: "AAAA-MM-DD" },
    { chave: "latitude", rotulo: "Latitude", tipo: "num" },
    { chave: "longitude", rotulo: "Longitude", tipo: "num" },
    { chave: "db_path", rotulo: "Arquivo do banco SQLite", tipo: "texto" },
    { chave: "api_host", rotulo: "Host da API", tipo: "texto" },
    { chave: "api_port", rotulo: "Porta da API", tipo: "num" },
  ],
  avancado: reg([
    "bloco_a_start", "bloco_a_count", "bloco_b_start", "bloco_b_count", "bloco_c_start", "bloco_c_count",
    "reg_status", "reg_temp", "reg_e_dia", "reg_e_total", "reg_v_pv1", "reg_i_pv1", "reg_v_pv2", "reg_i_pv2",
    "reg_v_l1", "reg_v_l2", "reg_v_l3", "reg_i_l1", "reg_i_l2", "reg_i_l3", "reg_f_grid", "reg_p_total", "reg_pf",
  ]),
};
const ABAS: [Aba, string][] = [["conexao", "Conexão"], ["coleta", "Coleta e nuvem"], ["telegram", "Telegram"], ["sistema", "Sistema"], ["avancado", "Avançado"]];
const NUMERICOS = new Set(Object.values(CAMPOS).flat().filter((c) => c.tipo === "num").map((c) => c.chave));

const erroDe = (e: unknown) => (e instanceof Falhou ? e.message : "Não deu certo. Tente de novo.");

export function Config({ aoVoltar }: { aoVoltar: () => void }) {
  const [aba, setAba] = useState<Aba>("conexao");
  const [cfg, setCfg] = useState<Configuracao | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  useEffect(() => { api.config().then(setCfg).catch((e) => setErroCarga(erroDe(e))); }, []);

  const set = (chave: string, v: string | boolean) => { setCfg((c) => ({ ...c, [chave]: v })); setMsg(null); };
  /** o servidor espera números como número; o campo de texto guarda tudo como texto */
  const pronta = (): Configuracao => {
    const c: Configuracao = { ...cfg };
    for (const k of NUMERICOS) if (c[k] !== undefined && c[k] !== null && c[k] !== "") c[k] = Number(String(c[k]).replace(",", "."));
    return c;
  };
  async function rodar(nome: string, f: () => Promise<{ ok: boolean; texto: string }>) {
    setOcupado(nome); setMsg(null);
    try { setMsg(await f()); } catch (e) { setMsg({ ok: false, texto: erroDe(e) }); } finally { setOcupado(null); }
  }
  const salvar = () => rodar("salvar", async () => { await api.salvarConfig(pronta()); return { ok: true, texto: "Configurações salvas." }; });
  const testarInversor = () => rodar("inversor", async () => { const r = await api.testarInversor(pronta()); return { ok: r.success, texto: `Inversor: ${r.message}` }; });
  const testarWs = () => rodar("ws", async () => { const r = await api.testarWs(pronta()); return { ok: r.success, texto: `WebSocket: ${r.message}` }; });
  const testarTelegram = () => rodar("telegram", async () => { await api.salvarConfig(pronta()); const r = await api.testarTelegram(); return { ok: r.ok, texto: `Telegram: ${r.message}` }; });

  const tela = (c: React.ReactNode) => <Tela titulo="Configuração" direita={<Voltar aoVoltar={aoVoltar} />}>{c}</Tela>;
  if (erroCarga) return tela(<Vazio>{erroCarga}</Vazio>);
  if (!cfg) return tela(<Vazio>Carregando…</Vazio>);

  return tela(
    <>
      <Texto suave>Parâmetros do inversor, da coleta e das notificações. Mexa só se souber o que está fazendo.</Texto>
      <Opcoes valor={aba} aoMudar={(a) => { setAba(a); setMsg(null); }} opcoes={ABAS} />
      <Cartao titulo={ABAS.find((a) => a[0] === aba)![1]}>
        {CAMPOS[aba].map((c) => c.tipo === "sim" ? (
          <Chave key={c.chave} rotulo={c.rotulo} valor={!!cfg[c.chave]} aoMudar={(v) => set(c.chave, v)} />
        ) : (
          <Campo key={c.chave} rotulo={c.rotulo} ajuda={c.ajuda} value={cfg[c.chave] == null ? "" : String(cfg[c.chave])} onChangeText={(t) => set(c.chave, t)}
            keyboardType={c.tipo === "num" ? "numeric" : "default"} secureTextEntry={c.tipo === "segredo"} />
        ))}
        {aba === "conexao" ? <Botao vazio texto="Testar conexão com o inversor" carregando={ocupado === "inversor"} aoTocar={() => void testarInversor()} /> : null}
        {aba === "coleta" ? <Botao vazio texto="Testar WebSocket" carregando={ocupado === "ws"} aoTocar={() => void testarWs()} /> : null}
        {aba === "telegram" ? <Botao vazio texto="Salvar e enviar mensagem de teste" carregando={ocupado === "telegram"} aoTocar={() => void testarTelegram()} /> : null}
      </Cartao>
      {msg ? <Mensagem ok={msg.ok} texto={msg.texto} /> : null}
      <Botao texto="Salvar" carregando={ocupado === "salvar"} aoTocar={() => void salvar()} />
    </>,
  );
}
