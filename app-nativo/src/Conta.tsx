// Mais: quem está logado, o endereço em uso, a versão do aplicativo, o PIN e a atualização.
import * as Application from "expo-application";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { desligarTarefa } from "./tarefa";
import { atualizar, type VersaoPublicada, versaoNova } from "./atualizar";
import { api, escolherEndereco, Falhou, guardarPin, ondeEstou, sair } from "./api";
import type { Eu } from "./tipos";
import { COR, Cartao, Tela, Texto, Voltar } from "./ui";

export function Conta({ eu, nova, aoSair, aoVoltar }: { eu: Eu; nova: VersaoPublicada | null; aoSair: () => void; aoVoltar: () => void }) {
  const [onde, setOnde] = useState(ondeEstou());
  const [procurando, setProcurando] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [baixando, setBaixando] = useState(false);
  const [pin, setPin] = useState({ atual: "", novo: "", repetir: "" });
  const [pinMsg, setPinMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  async function procurar() {
    setProcurando(true);
    setMsg(null);
    const v = await versaoNova();
    setProcurando(false);
    if (!v) setMsg("Você já está com a versão mais nova.");
    else await instalar(v);
  }
  async function instalar(v: VersaoPublicada) {
    setBaixando(true);
    try { await atualizar(v); } catch { setMsg("Não deu para baixar a atualização. Tente de novo."); }
    setBaixando(false);
  }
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
    { text: "Cancelar", style: "cancel" }, { text: "Sair", style: "destructive", onPress: () => void desligarTarefa().then(sair).then(aoSair) },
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
