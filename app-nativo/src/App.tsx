// O aplicativo do Deye Bridge. Entra com usuário e PIN (os mesmos do painel). Cinco abas embaixo (Início, Painel, Contas, Avisos e
// Mais); o Mais abre as outras telas (Histórico, Usina, Logs, Usuários, Configuração, Conta). Os avisos chegam como notificação
// do telefone, com o aplicativo aberto ou fechado (tarefa.ts).
import * as Notifications from "expo-notifications";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View } from "react-native";

import { api, aoPerderSessao, escolherEndereco } from "./api";
import { atualizar, type VersaoPublicada, versaoNova } from "./atualizar";
import { Avisos } from "./Avisos";
import { Completo } from "./Completo";
import { Config } from "./Ajustes";
import { Conta } from "./Conta";
import { Contas } from "./Contas";
import { Entrar } from "./Entrar";
import { Historico } from "./Historico";
import { Inicio } from "./Inicio";
import { Logs } from "./Logs";
import { Mais, type Sub } from "./Mais";
import { useMargens } from "./margens";
import { pedirPermissao } from "./notificar";
import { desligarTarefa, ligarTarefa, verificarAvisos } from "./tarefa";
import type { Eu } from "./tipos";
import { COR } from "./ui";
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

function Raiz() {
  const [eu, setEu] = useState<Eu | null | undefined>(undefined); // undefined = ainda vendo se já está logado
  const [aba, setAba] = useState<Aba>("inicio");
  const [sub, setSub] = useState<Sub | null>(null);
  const [naoLidos, setNaoLidos] = useState(0);
  const [nova, setNova] = useState<VersaoPublicada | null>(null);
  const [baixando, setBaixando] = useState(false);
  const { top, bottom } = useMargens();

  const ver = useCallback(async () => {
    try { setEu(await api.eu()); } catch { setEu(null); }
  }, []);

  useEffect(() => {
    aoPerderSessao(() => { setEu(null); void desligarTarefa(); });
    void (async () => {
      await escolherEndereco();
      await ver();
      setNova(await versaoNova());
    })();
    return () => aoPerderSessao(null);
  }, [ver]);

  // avisos: pergunta ao servidor de minuto em minuto (e fechado, a tarefa em segundo plano faz o mesmo a cada 15 min)
  useEffect(() => {
    if (!eu) return;
    void pedirPermissao();
    void ligarTarefa();
    const checar = () => {
      api.contarAvisos().then((r) => setNaoLidos(r.count)).catch(() => {});
      verificarAvisos().catch(() => {});
    };
    checar();
    const t = setInterval(checar, 60_000);
    // tocar na notificação abre os Avisos
    const sub = Notifications.addNotificationResponseReceivedListener(() => { setSub(null); setAba("avisos"); });
    return () => { clearInterval(t); sub.remove(); };
  }, [eu]);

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
  if (eu === null) return <Entrar aoEntrar={() => void ver()} />;

  const voltar = () => setSub(null);
  const sair = () => { setEu(null); setSub(null); setAba("inicio"); };
  const conteudo = sub === "historico" ? <Historico aoVoltar={voltar} />
    : sub === "usina" ? <Usina aoVoltar={voltar} />
    : sub === "logs" ? <Logs aoVoltar={voltar} />
    : sub === "usuarios" && eu.master ? <Usuarios eu={eu} aoVoltar={voltar} />
    : sub === "config" && eu.master ? <Config aoVoltar={voltar} />
    : sub === "conta" ? <Conta eu={eu} nova={nova} aoSair={sair} aoVoltar={voltar} />
    : aba === "inicio" ? <Inicio />
    : aba === "painel" ? <Completo />
    : aba === "contas" ? <Contas />
    : aba === "avisos" ? <Avisos aoLer={() => setNaoLidos(0)} />
    : <Mais eu={eu} nova={!!nova} abrir={setSub} />;

  return (
    <View style={{ flex: 1, backgroundColor: COR.fundo }}>
      {nova ? (
        <Pressable style={[s.aviso, { paddingTop: top + 8 }]} disabled={baixando} onPress={async () => { setBaixando(true); try { await atualizar(nova); } catch { /* tenta de novo */ } setBaixando(false); }}>
          <Text style={s.avisoTexto}>{baixando ? "Baixando a atualização…" : `Versão ${nova.versionName} disponível. Toque para atualizar.`}</Text>
        </Pressable>
      ) : null}
      <View style={{ flex: 1 }}>{conteudo}</View>
      {/* uma faixa sólida sob o relógio: o conteúdo rola por baixo dela e não atrapalha a leitura */}
      {!nova ? <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, height: top, backgroundColor: COR.fundo }} /> : null}
      <View style={[s.barra, { paddingBottom: bottom }]}>
        {ABAS.map((a) => {
          const ativa = !sub && aba === a.id;
          return (
            <Pressable key={a.id} style={s.aba} onPress={() => { setSub(null); setAba(a.id); }}>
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
  aviso: { backgroundColor: COR.solar, paddingVertical: 10, paddingHorizontal: 16 },
  avisoTexto: { color: "#000", fontWeight: "700", fontSize: 13, textAlign: "center" },
});
