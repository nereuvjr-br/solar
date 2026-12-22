// Mais: as telas que não cabem na barra de baixo. Configuração e Usuários só aparecem para o master.
import { Pressable, Text, View } from "react-native";

import type { Eu } from "./tipos";
import { COR, Cartao, Tela } from "./ui";

export type Sub = "historico" | "usina" | "celular" | "logs" | "usuarios" | "config" | "conta";

export function Mais({ eu, nova, abrir }: { eu: Eu; nova: boolean; abrir: (s: Sub) => void }) {
  const itens: { id: Sub; icone: string; nome: string; texto: string; so?: "master" }[] = [
    { id: "historico", icone: "📈", nome: "Histórico", texto: "Gráficos por dia ou por período" },
    { id: "usina", icone: "🏭", nome: "Usina", texto: "Desempenho, diagnóstico e simulador de placas" },
    { id: "celular", icone: "📱", nome: "Avisos no celular", texto: "Como e quando este telefone avisa" },
    { id: "logs", icone: "🧾", nome: "Logs", texto: "O registro do sistema" },
    { id: "usuarios", icone: "👥", nome: "Usuários", texto: "Quem tem acesso e os PINs", so: "master" },
    { id: "config", icone: "🔧", nome: "Configuração", texto: "Inversor, coleta e notificações", so: "master" },
    { id: "conta", icone: "👤", nome: "Conta e aplicativo", texto: nova ? "Há uma versão nova do aplicativo" : "Meu PIN, conexão, versão e sair" },
  ];
  return (
    <Tela titulo="Mais">
      <Cartao titulo={eu.login} nota={eu.master ? "Usuário master: cria usuários e mexe nas configurações" : "Você vê a usina e as contas de luz"}>
        <View />
      </Cartao>
      {itens.filter((i) => !i.so || eu.master).map((i) => (
        <Pressable key={i.id} onPress={() => abrir(i.id)} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: COR.cartao, borderColor: i.id === "conta" && nova ? COR.solar : COR.borda, borderWidth: 1, borderRadius: 14, padding: 16 }}>
            <Text style={{ fontSize: 26 }}>{i.icone}</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>{i.nome}</Text>
              <Text style={{ color: i.id === "conta" && nova ? COR.solar : COR.suave, fontSize: 13 }}>{i.texto}</Text>
            </View>
            <Text style={{ color: COR.apagado, fontSize: 22 }}>›</Text>
          </View>
        </Pressable>
      ))}
    </Tela>
  );
}
