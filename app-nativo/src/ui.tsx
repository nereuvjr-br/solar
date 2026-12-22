// Peças visuais do aplicativo: cores, cartões, indicadores e a moldura das telas.
import { useState, type ReactNode, type Ref } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, View, type ScrollViewInstance, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { useMargens } from "./margens";

export const COR = {
  fundo: "#0b1220", cartao: "#111a2e", borda: "#1f2a44", texto: "#e2e8f0", suave: "#94a3b8", apagado: "#64748b",
  solar: "#f59e0b", verde: "#34d399", vermelho: "#f87171", azul: "#38bdf8", cinza: "#cbd5e1",
};

/** `rolagem` dá acesso ao ScrollView, para rolar até um item */
export function Tela({ titulo, direita, children, aoAtualizar, atualizando, rolagem }: {
  titulo: string; direita?: ReactNode; children: ReactNode; aoAtualizar?: () => void; atualizando?: boolean; rolagem?: Ref<ScrollViewInstance>;
}) {
  const { top } = useMargens();
  return (
    <ScrollView
      ref={rolagem}
      keyboardShouldPersistTaps="handled" // com o teclado aberto, o primeiro toque num botão já vale
      style={{ flex: 1, backgroundColor: COR.fundo }}
      contentContainerStyle={{ paddingTop: top + 12, paddingHorizontal: 16, paddingBottom: 24, gap: 14 }}
      refreshControl={aoAtualizar ? <RefreshControl refreshing={!!atualizando} onRefresh={aoAtualizar} tintColor={COR.solar} /> : undefined}
    >
      <View style={s.cabeca}>
        <Text style={s.titulo}>{titulo}</Text>
        {direita}
      </View>
      {children}
    </ScrollView>
  );
}

export function Cartao({ titulo, nota, children, estilo }: { titulo?: string; nota?: string; children: ReactNode; estilo?: StyleProp<ViewStyle> }) {
  return (
    <View style={[s.cartao, estilo]}>
      {titulo ? <Text style={s.cartaoTitulo}>{titulo}</Text> : null}
      {nota ? <Text style={s.nota}>{nota}</Text> : null}
      {children}
    </View>
  );
}

export function Barra({ pct, cor = COR.solar }: { pct: number | null; cor?: string }) {
  if (pct == null) return null;
  return (
    <View style={s.trilho}>
      <View style={{ height: "100%", width: `${Math.max(0, Math.min(pct, 100))}%`, backgroundColor: cor, borderRadius: 4 }} />
    </View>
  );
}

export function Indicador({ rotulo, valor, unidade, pct, cor = COR.texto, children }: {
  rotulo: string; valor: string; unidade?: string; pct?: number | null; cor?: string; children?: ReactNode;
}) {
  return (
    <Cartao>
      <Text style={s.rotulo}>{rotulo}</Text>
      <Text style={[s.valor, { color: cor }]}>{valor}{unidade ? <Text style={s.unidade}> {unidade}</Text> : null}</Text>
      {pct != null ? <Barra pct={pct} /> : null}
      {children}
    </Cartao>
  );
}

/** Voltar: aparece nas telas abertas pelo Mais */
export const Voltar = ({ aoVoltar }: { aoVoltar: () => void }) => (
  <Pressable onPress={aoVoltar} hitSlop={10} style={{ paddingVertical: 4 }}>
    <Text style={{ color: COR.solar, fontSize: 15, fontWeight: "600" }}>‹ Voltar</Text>
  </Pressable>
);

export function Botao({ texto, aoTocar, vazio, perigo, carregando, pequeno }: {
  texto: string; aoTocar: () => void; vazio?: boolean; perigo?: boolean; carregando?: boolean; pequeno?: boolean;
}) {
  const cor = perigo ? COR.vermelho : COR.solar;
  return (
    <Pressable onPress={aoTocar} disabled={carregando} style={{
      borderRadius: 10, alignItems: "center", paddingVertical: pequeno ? 8 : 12, paddingHorizontal: pequeno ? 14 : 0,
      backgroundColor: vazio ? "transparent" : cor, borderWidth: vazio ? 1 : 0, borderColor: vazio && perigo ? COR.vermelho : COR.borda, opacity: carregando ? 0.6 : 1,
    }}>
      {carregando ? <ActivityIndicator color={vazio ? COR.texto : "#000"} /> : (
        <Text style={{ color: vazio ? (perigo ? COR.vermelho : COR.texto) : "#000", fontSize: pequeno ? 13 : 15, fontWeight: "700" }}>{texto}</Text>
      )}
    </Pressable>
  );
}

export function Campo({ rotulo, ajuda, ...p }: { rotulo: string; ajuda?: string } & TextInputProps) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: COR.cinza, fontSize: 13, fontWeight: "600" }}>{rotulo}</Text>
      <TextInput {...p} placeholderTextColor={COR.apagado} autoCapitalize="none" autoCorrect={false}
        style={{ backgroundColor: "#1e293b", borderColor: COR.borda, borderWidth: 1, borderRadius: 10, color: "#fff", fontSize: 15, paddingHorizontal: 12, paddingVertical: 10 }} />
      {ajuda ? <Text style={{ color: COR.apagado, fontSize: 12 }}>{ajuda}</Text> : null}
    </View>
  );
}

export function Chave({ rotulo, valor, aoMudar }: { rotulo: string; valor: boolean; aoMudar: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <Text style={{ color: COR.texto, fontSize: 14, flex: 1 }}>{rotulo}</Text>
      <Switch value={valor} onValueChange={aoMudar} trackColor={{ true: COR.solar, false: COR.borda }} thumbColor="#fff" />
    </View>
  );
}

/** Uma fileira de opções para escolher uma (períodos, filtros) */
export function Opcoes<T extends string | number>({ valor, opcoes, aoMudar }: { valor: T; opcoes: [T, string][]; aoMudar: (v: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
      {opcoes.map(([v, nome]) => (
        <Pressable key={String(v)} onPress={() => aoMudar(v)} style={{
          borderRadius: 999, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 7,
          borderColor: v === valor ? COR.solar : COR.borda, backgroundColor: v === valor ? COR.solar + "22" : "transparent",
        }}>
          <Text style={{ color: v === valor ? COR.solar : COR.suave, fontSize: 13, fontWeight: v === valor ? "700" : "400" }}>{nome}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** Lista de medidas em pares nome/valor */
export function Medidas({ itens }: { itens: [string, string, string?][] }) {
  return (
    <View>
      {itens.map(([nome, valor, nota], i) => (
        <View key={nome} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12, paddingVertical: 8, borderTopColor: COR.borda, borderTopWidth: i ? 1 : 0 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: COR.cinza, fontSize: 14 }}>{nome}</Text>
            {nota ? <Text style={{ color: COR.apagado, fontSize: 12 }}>{nota}</Text> : null}
          </View>
          <Text style={{ color: "#fff", fontSize: 14, fontWeight: "700", textAlign: "right", flexShrink: 1 }}>{valor}</Text>
        </View>
      ))}
    </View>
  );
}

export const Mensagem = ({ ok, texto }: { ok: boolean; texto: string }) => (
  <Text style={{ color: ok ? COR.verde : COR.vermelho, fontSize: 13, lineHeight: 18 }}>{texto}</Text>
);

export const Texto = ({ children, suave, pequeno, cor }: { children: ReactNode; suave?: boolean; pequeno?: boolean; cor?: string }) => (
  <Text style={{ color: cor ?? (suave ? COR.suave : COR.texto), fontSize: pequeno ? 12 : 14, lineHeight: pequeno ? 17 : 20 }}>{children}</Text>
);

export const Vazio = ({ children }: { children: ReactNode }) => (
  <View style={{ paddingVertical: 24, alignItems: "center" }}>
    <Text style={{ color: COR.suave, fontSize: 14, textAlign: "center" }}>{children}</Text>
  </View>
);

/** Diz que os dados da tela são antigos, com a hora deles e o motivo. Não aparece quando `quando` é null (useDados, useLeitura). */
export const CopiaDe = ({ quando, erro }: { quando: string | null; erro?: string | null }) => quando ? (
  <View style={{ backgroundColor: COR.solar + "1a", borderColor: COR.solar, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 }}>
    <Text style={{ color: COR.solar, fontSize: 13, fontWeight: "700" }}>Dados de {quando}</Text>
    <Text style={{ color: COR.suave, fontSize: 12, lineHeight: 17 }}>{erro ?? "O telefone está sem notícias do servidor desde então."}</Text>
  </View>
) : null;

/** Faixa no alto do aplicativo: um recado curto que pode ser tocado. `botao` é o texto do que o toque faz. */
export function Faixa({ texto, botao, aoTocar, ocupada, tom = "aviso" }: {
  texto: string; botao?: string; aoTocar?: () => void; ocupada?: boolean; tom?: "aviso" | "problema";
}) {
  const cor = tom === "aviso" ? "#000" : "#fff";
  return (
    <Pressable onPress={aoTocar} disabled={ocupada || !aoTocar} style={{
      backgroundColor: tom === "aviso" ? COR.solar : "#7f1d1d", paddingVertical: 10, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12,
    }}>
      <Text style={{ color: cor, fontWeight: "700", fontSize: 13, lineHeight: 18, flexShrink: 1, textAlign: "center" }}>{texto}</Text>
      {ocupada ? <ActivityIndicator color={cor} size="small" /> : botao ? <Text style={{ color: cor, fontWeight: "700", fontSize: 13, textDecorationLine: "underline" }}>{botao}</Text> : null}
    </Pressable>
  );
}

/** Um cartão que abre e fecha ao tocar no título. `resumo` aparece embaixo do título mesmo fechado. */
export function Recolhido({ titulo, resumo, aberto = false, children }: { titulo: string; resumo?: ReactNode; aberto?: boolean; children: ReactNode }) {
  const [abre, setAbre] = useState(aberto);
  return (
    <View style={s.cartao}>
      <Pressable onPress={() => setAbre(!abre)} accessibilityRole="button" accessibilityState={{ expanded: abre }} hitSlop={8} style={{ gap: 6 }}>
        <View style={s.cabeca}>
          <Text style={[s.cartaoTitulo, { flexShrink: 1 }]}>{titulo}</Text>
          <Text style={{ color: COR.solar, fontSize: 18, fontWeight: "700" }}>{abre ? "−" : "+"}</Text>
        </View>
        {resumo}
      </Pressable>
      {abre ? children : null}
    </View>
  );
}

/** "O que significam essas palavras?": pares palavra e explicação, fechado até tocar */
export const Glossario = ({ palavras }: { palavras: [string, string][] }) => (
  <Recolhido titulo="O que significam essas palavras?">
    {palavras.map(([p, texto]) => (
      <View key={p} style={{ gap: 2, paddingTop: 6 }}>
        <Text style={{ color: COR.texto, fontSize: 14, fontWeight: "700" }}>{p}</Text>
        <Texto pequeno suave>{texto}</Texto>
      </View>
    ))}
  </Recolhido>
);

export function Selo({ texto, cor }: { texto: string; cor: string }) {
  return (
    <View style={[s.selo, { borderColor: cor }]}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: cor }} />
      <Text style={{ color: cor, fontSize: 12, fontWeight: "600" }}>{texto}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  cabeca: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  titulo: { color: "#fff", fontSize: 24, fontWeight: "700", flexShrink: 1 },
  cartao: { backgroundColor: COR.cartao, borderColor: COR.borda, borderWidth: 1, borderRadius: 14, padding: 16, gap: 8 },
  cartaoTitulo: { color: "#fff", fontSize: 16, fontWeight: "700" },
  nota: { color: COR.suave, fontSize: 13, lineHeight: 18 },
  trilho: { height: 8, backgroundColor: COR.borda, borderRadius: 4, overflow: "hidden" },
  rotulo: { color: COR.suave, fontSize: 13 },
  valor: { fontSize: 30, fontWeight: "700" },
  unidade: { fontSize: 15, fontWeight: "400", color: COR.suave },
  selo: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
});
