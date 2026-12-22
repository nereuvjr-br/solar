// O aplicativo do Deye Bridge. Entra com usuário e PIN (os mesmos do painel). Cinco abas embaixo (Início, Painel, Contas, Avisos e
// Mais); o Mais abre as outras telas (Histórico, Usina, Logs, Usuários, Configuração, Conta). Os avisos chegam como notificação
// do telefone, com o aplicativo aberto ou fechado (tarefa.ts). Sem internet, abre com o último usuário e os dados guardados.
import * as Application from "expo-application";
import * as IntentLauncher from "expo-intent-launcher";
import * as Notifications from "expo-notifications";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, AppState, BackHandler, Linking, Pressable, StyleSheet, Text, View } from "react-native";

import { api, aoPerderSessao, conferirUsuario, escolherEndereco, SemSessao, ultimoUsuario } from "./api";
import { useAtualizacao } from "./atualizar";
import { Avisos } from "./Avisos";
import { AvisosCelular } from "./AvisosCelular";
import { Completo } from "./Completo";
import { Config } from "./Ajustes";
import { Conta } from "./Conta";
import { Contas } from "./Contas";
import { useSemConexao } from "./dados";
import { Entrar } from "./Entrar";
import { Historico } from "./Historico";
import { Inicio } from "./Inicio";
import { Logs } from "./Logs";
import { Mais, type Sub } from "./Mais";
import { TopoOcupado, useMargens } from "./margens";
import { pedirPermissao } from "./notificar";
import { ligarTarefa, verificarAvisos } from "./tarefa";
import type { Eu } from "./tipos";
import { COR, Faixa } from "./ui";
import { Usina } from "./Usina";
import { Usuarios } from "./Usuarios";

type Aba = "inicio" | "painel" | "contas" | "avisos" | "mais";
const ABAS: { id: Aba; icone: string; nome: string }[] = [
  { id: "inicio", icone: "☀️", nome: "Início" },
  { id: "painel", icone: "📊", nome: "Painel" },
  { id: "contas", icone: "💡", nome: "Contas" },
  { id: "avisos", icone: "🔔", nome: "Avisos" },
  { id: "mais", icone: "☰", nome: "Mais" },
];

export default function App() {
  return (
    <>
      <StatusBar style="light" />
      <Raiz />
    </>
  );
}

/** Abre os ajustes de notificação deste aplicativo no Android. */
async function abrirAjustesDeAviso() {
  try {
    await IntentLauncher.startActivityAsync("android.settings.APP_NOTIFICATION_SETTINGS", { extra: { "android.provider.extra.APP_PACKAGE": Application.applicationId } });
  } catch {
    await Linking.openSettings().catch(() => {});
  }
}

function Raiz() {
  const [eu, setEu] = useState<Eu | null | undefined>(undefined); // undefined = ainda vendo se já está logado
  const [motivo, setMotivo] = useState<string | null>(null); // por que voltou para "Entrar"
  const [aba, setAba] = useState<Aba>("inicio");
  const [sub, setSub] = useState<Sub | null>(null);
  const [tocado, setTocado] = useState<{ id: number | null; vez: number }>({ id: null, vez: 0 }); // o aviso da notificação tocada
  const [naoLidos, setNaoLidos] = useState(0);
  const [bloqueado, setBloqueado] = useState(false); // o Android não deixa este aplicativo notificar
  const [tentando, setTentando] = useState(false);
  const { top, bottom } = useMargens();
  const semRede = useSemConexao();
  const atualizacao = useAtualizacao(!!eu);
  const { nova } = atualizacao;
  const logado = !!eu;

  // Só vai para "Entrar" quem nunca entrou ou teve o PIN recusado. Sem resposta do servidor, segue com o último usuário.
  const ver = useCallback(async () => {
    try {
      const e = await conferirUsuario();
      setEu((ja) => (ja && ja.id === e.id && ja.login === e.login && ja.master === e.master ? ja : e));
    } catch (e) {
      const ultimo = e instanceof SemSessao ? null : await ultimoUsuario().catch(() => null); // sem sessão, aoPerderSessao já trocou a tela
      setEu((ja) => ja ?? ultimo);
    }
  }, []);

  useEffect(() => {
    aoPerderSessao((m) => { setMotivo(m); setEu(null); setSub(null); });
    void (async () => {
      const ultimo = await ultimoUsuario().catch(() => null);
      await escolherEndereco();
      if (!ultimo) { setEu(null); return; }
      if (ultimo.id) setEu(ultimo); // abre já; o servidor confirma em seguida
      await ver();
    })();
    return () => aoPerderSessao(null);
  }, [ver]);

  // sem conexão: tenta de novo sozinho a cada 20 s e ao voltar para o aplicativo
  useEffect(() => {
    if (!logado || !semRede) return;
    let indo = false;
    const tentar = async () => { if (indo) return; indo = true; await ver(); indo = false; };
    const t = setInterval(() => void tentar(), 20_000);
    const s = AppState.addEventListener("change", (e) => { if (e === "active") void tentar(); });
    return () => { clearInterval(t); s.remove(); };
  }, [logado, semRede, ver]);

  // Tocar na notificação abre os Avisos naquele aviso. O ouvinte fica ligado desde o começo; se o aplicativo estava fechado, o
  // toque já aconteceu e fica guardado em getLastNotificationResponse até ser lido.
  useEffect(() => {
    const abrir = (r: Notifications.NotificationResponse | null) => {
      if (!r) return;
      Notifications.clearLastNotificationResponse();
      const d = (r.notification.request.content.data ?? {}) as { id?: unknown; abrir?: unknown };
      if (d.abrir === "conta") { setSub("conta"); return; } // a notificação de versão nova
      setSub(null);
      setAba("avisos");
      setTocado((a) => ({ id: Number(d.id) || null, vez: a.vez + 1 }));
    };
    const s = Notifications.addNotificationResponseReceivedListener(abrir);
    abrir(Notifications.getLastNotificationResponse());
    return () => s.remove();
  }, []);

  // avisos: pergunta ao servidor de minuto em minuto (e fechado, a tarefa em segundo plano faz o mesmo a cada 15 min)
  useEffect(() => {
    if (!logado) return;
    const verPermissao = () => Notifications.getPermissionsAsync().then((p) => setBloqueado(!p.granted)).catch(() => {});
    void pedirPermissao().then(verPermissao);
    void ligarTarefa();
    const checar = () => {
      api.contarAvisos().then((r) => setNaoLidos(r.count)).catch(() => {});
      verificarAvisos().catch(() => {});
    };
    checar();
    const t = setInterval(checar, 60_000);
    const s = AppState.addEventListener("change", (e) => { if (e === "active") void verPermissao(); }); // pode ter liberado nos ajustes
    return () => { clearInterval(t); s.remove(); };
  }, [logado]);

  // o botão voltar do Android: fecha a tela aberta, depois volta ao Início, e só então sai
  useEffect(() => {
    const h = BackHandler.addEventListener("hardwareBackPress", () => {
      if (sub) { setSub(null); return true; }
      if (aba !== "inicio") { setAba("inicio"); return true; }
      return false;
    });
    return () => h.remove();
  }, [sub, aba]);

  if (eu === undefined) {
    return <View style={{ flex: 1, backgroundColor: COR.fundo, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color={COR.solar} size="large" /></View>;
  }
  if (eu === null) return <Entrar motivo={motivo} aoEntrar={() => { setMotivo(null); setEu(undefined); void ver(); }} />;

  const voltar = () => setSub(null);
  const sair = () => { setMotivo(null); setEu(null); setSub(null); setAba("inicio"); };
  const conteudo = sub === "historico" ? <Historico aoVoltar={voltar} />
    : sub === "usina" ? <Usina aoVoltar={voltar} />
    : sub === "celular" ? <AvisosCelular aoVoltar={voltar} />
    : sub === "logs" ? <Logs aoVoltar={voltar} />
    : sub === "usuarios" && eu.master ? <Usuarios eu={eu} aoVoltar={voltar} />
    : sub === "config" && eu.master ? <Config aoVoltar={voltar} />
    : sub === "conta" ? <Conta eu={eu} atualizacao={atualizacao} aoSair={sair} aoVoltar={voltar} />
    : aba === "inicio" ? <Inicio />
    : aba === "painel" ? <Completo />
    : aba === "contas" ? <Contas />
    : aba === "avisos" ? <Avisos key={tocado.vez} abrirId={tocado.id} aoLer={() => setNaoLidos(0)} />
    : <Mais eu={eu} nova={!!nova} abrir={setSub} />;

  const faixas = [
    semRede ? <Faixa key="rede" tom="problema" texto="Sem conexão com o servidor." botao="Tentar de novo" ocupada={tentando}
      aoTocar={async () => { setTentando(true); await ver(); setTentando(false); }} /> : null,
    bloqueado ? <Faixa key="avisos" tom="problema" texto="As notificações estão bloqueadas: este telefone não avisa se a usina parar." botao="Abrir ajustes" aoTocar={() => void abrirAjustesDeAviso()} /> : null,
    nova && (!semRede || atualizacao.baixando) ? <Faixa key="versao" ocupada={atualizacao.baixando} aoTocar={() => void atualizacao.instalar(nova)}
      texto={atualizacao.baixando ? `Baixando a atualização…${atualizacao.pct != null ? ` ${atualizacao.pct}%` : ""}` : atualizacao.erro ?? `Versão ${nova.versionName} disponível. Toque para atualizar.`} /> : null,
  ].filter((f) => f !== null);
  const temFaixa = faixas.length > 0;

  return (
    <View style={{ flex: 1, backgroundColor: COR.fundo }}>
      {temFaixa ? <View style={{ paddingTop: top, gap: 1 }}>{faixas}</View> : null}
      <TopoOcupado.Provider value={temFaixa}><View style={{ flex: 1 }}>{conteudo}</View></TopoOcupado.Provider>
      {/* uma faixa sólida sob o relógio: o conteúdo rola por baixo dela e não atrapalha a leitura */}
      {!temFaixa ? <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, height: top, backgroundColor: COR.fundo }} /> : null}
      <View style={[s.barra, { paddingBottom: bottom }]}>
        {ABAS.map((a) => {
          const ativa = !sub && aba === a.id;
          return (
            <Pressable key={a.id} style={s.aba} onPress={() => { setSub(null); setAba(a.id); setTocado((x) => ({ ...x, id: null })); }}>
              <View>
                <Text style={{ fontSize: 21, opacity: ativa ? 1 : 0.55 }}>{a.icone}</Text>
                {a.id === "avisos" && naoLidos > 0 ? <View style={s.bolinha}><Text style={s.bolinhaTexto}>{naoLidos > 9 ? "9+" : naoLidos}</Text></View> : null}
              </View>
              <Text style={{ fontSize: 11, color: ativa ? COR.solar : COR.suave, fontWeight: ativa ? "700" : "400" }}>{a.nome}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  barra: { flexDirection: "row", backgroundColor: COR.cartao, borderTopColor: COR.borda, borderTopWidth: 1, paddingTop: 8 },
  aba: { flex: 1, alignItems: "center", gap: 2 },
  bolinha: { position: "absolute", top: -4, right: -10, backgroundColor: COR.vermelho, borderRadius: 9, minWidth: 18, height: 18, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  bolinhaTexto: { color: "#fff", fontSize: 10, fontWeight: "700" },
});
