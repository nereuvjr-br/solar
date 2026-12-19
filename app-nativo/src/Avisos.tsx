// Avisos: o que está errado agora (calculado no telefone) e o histórico guardado no servidor.
import { Pressable, Text, View } from "react-native";

import { api } from "./api";
import { useDados, useLeitura } from "./dados";
import { COR_AVISO, AvisoCartao, useAvisos } from "./Inicio";
import { COR, Cartao, Tela, Texto, Vazio } from "./ui";

export function Avisos({ aoLer }: { aoLer: () => void }) {
  const { d } = useLeitura();
  const agora = useAvisos(d);
  const { dados, erro, carregando, recarregar } = useDados(api.avisos, 60_000);

  async function lerTodos() {
    await api.lerTodosAvisos();
    await recarregar();
    aoLer();
  }

  return (
    <Tela titulo="Avisos" aoAtualizar={() => void recarregar()} atualizando={carregando}>
      <Cartao titulo="Agora" nota="O que a usina está mostrando neste momento.">
        {agora.length === 0 ? <Texto suave>Nada para conferir. Tudo certo com a usina. ✅</Texto> : null}
      </Cartao>
      {agora.map((a) => <AvisoCartao key={a.id} a={a} />)}

      <Cartao titulo="Histórico" nota={dados ? (dados.total_nao_lidos ? `${dados.total_nao_lidos} ainda não lido${dados.total_nao_lidos > 1 ? "s" : ""}` : "Tudo lido") : undefined}>
        {!dados ? <Vazio>{erro ?? "Carregando…"}</Vazio> : dados.alertas.length === 0 ? <Vazio>Nenhum aviso registrado.</Vazio> : (
          <>
            {dados.total_nao_lidos > 0 ? (
              <Pressable onPress={() => void lerTodos()} style={{ alignSelf: "flex-start", paddingVertical: 6 }}>
                <Text style={{ color: COR.solar, fontSize: 14, fontWeight: "600" }}>Marcar todos como lidos</Text>
              </Pressable>
            ) : null}
            {dados.alertas.map((a) => (
              <View key={a.id} style={{ borderTopColor: COR.borda, borderTopWidth: 1, paddingVertical: 10, gap: 2, opacity: a.lido ? 0.65 : 1 }}>
                <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: COR_AVISO[a.severity] }} />
                  <Text style={{ color: "#fff", fontSize: 14, fontWeight: a.lido ? "400" : "700", flex: 1 }}>{a.title}</Text>
                </View>
                <Texto pequeno suave>{a.message}</Texto>
                <Texto pequeno cor={COR.apagado}>{a.timestamp.slice(8, 10)}/{a.timestamp.slice(5, 7)} às {a.timestamp.slice(11, 16)}{a.resolved ? " · resolvido" : ""}</Texto>
              </View>
            ))}
          </>
        )}
      </Cartao>
    </Tela>
  );
}
