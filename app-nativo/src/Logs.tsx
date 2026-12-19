// Logs: o registro unificado do sistema, com filtro por nível, módulo e texto.
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { api } from "./api";
import { useDados } from "./dados";
import type { NivelLog } from "./tipos";
import { COR, Campo, Cartao, Opcoes, Tela, Voltar, Vazio } from "./ui";

const COR_NIVEL: Record<NivelLog, string> = { DEBUG: COR.suave, INFO: COR.azul, WARNING: COR.solar, ERROR: COR.vermelho, CRITICAL: COR.vermelho };

export function Logs({ aoVoltar }: { aoVoltar: () => void }) {
  const [nivel, setNivel] = useState<NivelLog | "">("");
  const [source, setSource] = useState("");
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  useEffect(() => { const t = setTimeout(() => setTermo(busca), 400); return () => clearTimeout(t); }, [busca]);

  const { dados, erro, carregando, recarregar } = useDados(() => api.logs({ nivel, source, busca: termo }), 30_000);
  // refaz a busca quando um filtro muda
  useEffect(() => { void recarregar(); }, [nivel, source, termo, recarregar]);

  return (
    <Tela titulo="Logs" direita={<Voltar aoVoltar={aoVoltar} />} aoAtualizar={() => void recarregar()} atualizando={carregando}>
      <Cartao>
        <Opcoes valor={nivel} aoMudar={setNivel} opcoes={[["", "Todos"], ["INFO", "Info+"], ["WARNING", "Avisos+"], ["ERROR", "Só erros"]]} />
        {dados?.sources_disponiveis.length ? (
          <Opcoes valor={source} aoMudar={setSource} opcoes={[["", "Todos os módulos"], ...dados.sources_disponiveis.map((s): [string, string] => [s, s])]} />
        ) : null}
        <Campo rotulo="Buscar na mensagem" value={busca} onChangeText={setBusca} placeholder="Digite para filtrar" />
      </Cartao>
      {erro ? <Vazio>{erro}</Vazio> : !dados ? <Vazio>Carregando…</Vazio> : dados.logs.length === 0 ? <Vazio>Nenhum log com esses filtros.</Vazio> : (
        <Cartao>
          {dados.logs.map((l, i) => (
            <View key={l.id} style={{ borderTopColor: COR.borda, borderTopWidth: i ? 1 : 0, paddingVertical: 8, gap: 2 }}>
              <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                <Text style={{ color: COR_NIVEL[l.level] ?? COR.suave, fontSize: 11, fontWeight: "700" }}>{l.level}</Text>
                <Text style={{ color: COR.apagado, fontSize: 11 }}>{l.source} · {l.timestamp.slice(0, 19).replace("T", " ")}</Text>
              </View>
              <Text style={{ color: COR.texto, fontSize: 13, lineHeight: 18 }}>{l.message}</Text>
            </View>
          ))}
        </Cartao>
      )}
    </Tela>
  );
}
