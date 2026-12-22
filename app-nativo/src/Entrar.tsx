import { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { entrar, Falhou, ondeEstou, pinRecusado } from "./api";
import { useMargens } from "./margens";
import { COR } from "./ui";

/** motivo = por que o aplicativo voltou a pedir o PIN */
export function Entrar({ aoEntrar, motivo }: { aoEntrar: () => void; motivo?: string | null }) {
  const { top, bottom } = useMargens();
  const [login, setLogin] = useState("");
  const [pin, setPin] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [indo, setIndo] = useState(false);

  async function ir() {
    if (!login.trim() || pin.length !== 6) { setErro("Digite o usuário e o PIN de 6 números."); return; }
    setIndo(true);
    setErro(null);
    try {
      await entrar(login.trim(), pin);
      aoEntrar();
    } catch (e) {
      setErro(e instanceof Falhou ? e.message : "Não deu certo. Tente de novo.");
      if (pinRecusado(e)) setPin(""); // sem rede, o que foi digitado continua lá para tentar de novo
    } finally {
      setIndo(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, backgroundColor: COR.fundo, paddingTop: top, paddingBottom: bottom }}>
      <View style={s.centro}>
        <View style={s.cartao}>
          <View style={s.marca}><Text style={{ fontSize: 26 }}>☀️</Text></View>
          <Text style={s.titulo}>Deye Bridge</Text>
          <Text style={s.sub}>{motivo ?? "Entre para ver a usina"}</Text>
          <Text style={s.rotulo}>Usuário</Text>
          <TextInput style={s.campo} value={login} onChangeText={setLogin} autoCapitalize="none" autoCorrect={false} placeholderTextColor={COR.apagado} />
          <Text style={s.rotulo}>PIN</Text>
          <TextInput style={s.campo} value={pin} onChangeText={(t) => setPin(t.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" secureTextEntry maxLength={6} onSubmitEditing={ir} />
          {erro ? <Text style={s.erro}>{erro}</Text> : null}
          <Pressable style={[s.botao, indo && { opacity: 0.6 }]} onPress={ir} disabled={indo}>
            {indo ? <ActivityIndicator color="#000" /> : <Text style={s.botaoTexto}>Entrar</Text>}
          </Pressable>
          <Text style={s.rodape}>{ondeEstou() === "casa" ? "Conectado pela rede de casa" : "Conectado pela internet"}</Text>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  centro: { flex: 1, justifyContent: "center", padding: 20 },
  cartao: { backgroundColor: COR.cartao, borderColor: COR.borda, borderWidth: 1, borderRadius: 16, padding: 22, gap: 8 },
  marca: { width: 52, height: 52, borderRadius: 14, backgroundColor: COR.solar, alignItems: "center", justifyContent: "center" },
  titulo: { color: "#fff", fontSize: 24, fontWeight: "700", marginTop: 8 },
  sub: { color: COR.suave, fontSize: 14, marginBottom: 10 },
  rotulo: { color: COR.cinza, fontSize: 13, fontWeight: "600", marginTop: 4 },
  campo: { backgroundColor: "#1e293b", borderColor: COR.borda, borderWidth: 1, borderRadius: 10, color: "#fff", fontSize: 17, paddingHorizontal: 14, paddingVertical: 12 },
  erro: { color: COR.vermelho, fontSize: 13, marginTop: 4 },
  botao: { backgroundColor: COR.solar, borderRadius: 10, paddingVertical: 14, alignItems: "center", marginTop: 12 },
  botaoTexto: { color: "#000", fontSize: 16, fontWeight: "700" },
  rodape: { color: COR.apagado, fontSize: 12, textAlign: "center", marginTop: 8 },
});
