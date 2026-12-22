// Mais: quem está logado, o endereço em uso, a versão do aplicativo, o PIN e a atualização.
import * as Application from "expo-application";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput } from "react-native";

import { desligarTarefa } from "./tarefa";
import type { Atualizacao, VersaoPublicada } from "./atualizar";
import { api, escolherEndereco, Falhou, guardarPin, ondeEstou, sair } from "./api";
import { aoMudarFila, filaAtual, limparFila } from "./envio";
import type { Eu } from "./tipos";
import { COR, Cartao, Tela, Texto, Voltar } from "./ui";

/** As contas em PDF escolhidas por quem saiu não ficam para quem entrar depois. Se uma está sendo guardada, a lista some assim que ela terminar. */
function esvaziarFila() {
  limparFila();
  if (filaAtual().fazendo !== "guardando") return;
  const fim = aoMudarFila(() => { if (!filaAtual().fazendo) { fim(); limparFila(); } });
}

export function Conta({ eu, atualizacao, aoSair, aoVoltar }: { eu: Eu; atualizacao: Atualizacao; aoSair: () => void; aoVoltar: () => void }) {
  const { nova, procurando, baixando, pct, erro: erroAtualizar } = atualizacao;
  const [onde, setOnde] = useState(ondeEstou());
  const [msg, setMsg] = useState<string | null>(null);
  const [pin, setPin] = useState({ atual: "", novo: "", repetir: "" });
  const [pinMsg, setPinMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  async function procurar() {
    setMsg(null);
    const c = await atualizacao.procurar();
    if (c.estado === "nova") await instalar(c.versao);
    else setMsg(c.estado === "em dia" ? "Você já está com a versão mais nova." : "Não consegui verificar agora. Confira a internet e tente de novo.");
  }
  const instalar = (v: VersaoPublicada) => { setMsg(null); return atualizacao.instalar(v); };
  async function trocarPin() {
    const { atual, novo, repetir } = pin;
    if (!/^\d{6}$/.test(novo)) { setPinMsg({ ok: false, texto: "O PIN novo precisa ter 6 números." }); return; }
    if (novo !== repetir) { setPinMsg({ ok: false, texto: "Os dois PINs novos não são iguais." }); return; }
    try {
      await api.trocarPin(atual, novo);
      await guardarPin(eu.login, novo);
      setPin({ atual: "", novo: "", repetir: "" });
      setPinMsg({ ok: true, texto: "PIN trocado. Os outros aparelhos precisam entrar de novo." });
    } catch (e) {
      setPinMsg({ ok: false, texto: e instanceof Falhou ? e.message : "Não deu certo." });
    }
  }
  const pergunta = () => Alert.alert("Sair?", "Você vai precisar do usuário e do PIN para entrar de novo.", [
    { text: "Cancelar", style: "cancel" }, { text: "Sair", style: "destructive", onPress: () => void desligarTarefa().then(sair).then(() => { esvaziarFila(); aoSair(); }) },
  ]);

  return (
    <Tela titulo="Conta e aplicativo" direita={<Voltar aoVoltar={aoVoltar} />}>
      <Cartao titulo={eu.login} nota={eu.master ? "Usuário master: cria usuários e mexe nas configurações" : "Você vê a usina e as contas de luz"}>
        <Pressable style={s.botaoVazio} onPress={pergunta}><Text style={s.botaoVazioTexto}>Sair</Text></Pressable>
      </Cartao>

      <Cartao titulo="Conexão">
        <Texto>{onde === "casa" ? "Pela rede de casa (rápida)" : "Pela internet"}</Texto>
        <Pressable style={s.botaoVazio} onPress={async () => setOnde(await escolherEndereco())}><Text style={s.botaoVazioTexto}>Testar de novo</Text></Pressable>
      </Cartao>

      <Cartao titulo="Aplicativo" nota={`Versão ${Application.nativeApplicationVersion} (${Application.nativeBuildVersion})`}>
        {nova ? <Texto cor={COR.solar}>Há uma versão nova: {nova.versionName}.</Texto> : null}
        <Pressable style={s.botao} onPress={() => (nova ? void instalar(nova) : void procurar())} disabled={procurando || baixando}>
          {procurando || baixando ? <ActivityIndicator color="#000" /> : <Text style={s.botaoTexto}>{nova ? "Atualizar agora" : "Procurar atualização"}</Text>}
        </Pressable>
        {baixando ? <Texto pequeno suave>Baixando a atualização…{pct != null ? ` ${pct}%` : ""}</Texto> : null}
        {!baixando && erroAtualizar ? <Texto pequeno cor={COR.vermelho}>{erroAtualizar}</Texto> : null}
        {msg ? <Texto pequeno suave>{msg}</Texto> : null}
      </Cartao>

      <Cartao titulo="Trocar meu PIN">
        {(["atual", "novo", "repetir"] as const).map((k) => (
          <TextInput key={k} style={s.campo} value={pin[k]} onChangeText={(t) => setPin({ ...pin, [k]: t.replace(/\D/g, "").slice(0, 6) })}
            placeholder={k === "atual" ? "PIN atual" : k === "novo" ? "PIN novo (6 números)" : "Repita o PIN novo"} placeholderTextColor={COR.apagado}
            keyboardType="number-pad" secureTextEntry maxLength={6} />
        ))}
        {pinMsg ? <Texto pequeno cor={pinMsg.ok ? COR.verde : COR.vermelho}>{pinMsg.texto}</Texto> : null}
        <Pressable style={s.botao} onPress={() => void trocarPin()}><Text style={s.botaoTexto}>Trocar PIN</Text></Pressable>
      </Cartao>

    </Tela>
  );
}

const s = StyleSheet.create({
  campo: { backgroundColor: "#1e293b", borderColor: COR.borda, borderWidth: 1, borderRadius: 10, color: "#fff", fontSize: 16, paddingHorizontal: 14, paddingVertical: 11 },
  botao: { backgroundColor: COR.solar, borderRadius: 10, paddingVertical: 12, alignItems: "center" },
  botaoTexto: { color: "#000", fontSize: 15, fontWeight: "700" },
  botaoVazio: { borderColor: COR.borda, borderWidth: 1, borderRadius: 10, paddingVertical: 11, alignItems: "center" },
  botaoVazioTexto: { color: COR.texto, fontSize: 14, fontWeight: "600" },
});
