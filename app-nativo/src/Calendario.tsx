// A escolha do dia: setas para o dia anterior e o seguinte e um calendário, feito aqui mesmo (sem módulo nativo). Não passa de hoje.
import { useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";

import { mesLongo } from "./faturas";
import { dataBR, diaCurto, diaDaSemana, hojeISO, semanasDoMes, somarDias, somarMeses } from "./formato";
import { COR, Botao } from "./ui";

/** `dia` é o último do período; com dias = 7, as setas andam de 7 em 7 e o calendário escolhe até quando. */
export function EscolhaDia({ dia, dias = 1, aoMudar }: { dia: string; dias?: number; aoMudar: (dia: string) => void }) {
  const [aberto, setAberto] = useState(false);
  const hoje = hojeISO();
  const primeiro = somarDias(dia, 1 - dias);
  const nome = dias === 1 ? dataBR(dia) : `${primeiro.slice(0, 4) === dia.slice(0, 4) ? diaCurto(primeiro) : dataBR(primeiro)} a ${dataBR(dia)}`;
  const nota = dias > 1 ? "Toque para escolher o último dia" : dia === hoje ? "Hoje" : dia === somarDias(hoje, -1) ? "Ontem" : diaDaSemana(dia);
  const andar = (n: number) => { const novo = somarDias(dia, n); aoMudar(novo > hoje ? hoje : novo); };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <Seta texto="‹" rotulo={dias === 1 ? "Dia anterior" : "Período anterior"} aoTocar={() => andar(-dias)} />
      <Pressable onPress={() => setAberto(true)} accessibilityRole="button" accessibilityHint="Abre o calendário" style={({ pressed }) => ({ flex: 1, alignItems: "center", paddingVertical: 4, opacity: pressed ? 0.6 : 1 })}>
        <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>📅 {nome}</Text>
        <Text style={{ color: COR.suave, fontSize: 12 }}>{nota}</Text>
      </Pressable>
      <Seta texto="›" rotulo={dias === 1 ? "Dia seguinte" : "Período seguinte"} parada={dia >= hoje} aoTocar={() => andar(dias)} />
      {aberto ? <Calendario dia={dia} primeiro={primeiro} hoje={hoje} aoFechar={() => setAberto(false)} aoEscolher={(d) => { setAberto(false); aoMudar(d); }} /> : null}
    </View>
  );
}

const Seta = ({ texto, rotulo, parada, aoTocar }: { texto: string; rotulo: string; parada?: boolean; aoTocar: () => void }) => (
  <Pressable onPress={aoTocar} disabled={parada} accessibilityRole="button" accessibilityLabel={rotulo} accessibilityState={{ disabled: !!parada }}
    style={{ width: 48, height: 44, alignItems: "center", justifyContent: "center", opacity: parada ? 0.25 : 1 }}>
    <Text style={{ color: COR.solar, fontSize: 32, lineHeight: 36 }}>{texto}</Text>
  </Pressable>
);

function Calendario({ dia, primeiro, hoje, aoEscolher, aoFechar }: { dia: string; primeiro: string; hoje: string; aoEscolher: (dia: string) => void; aoFechar: () => void }) {
  const [mes, setMes] = useState(dia.slice(0, 7));
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={aoFechar}>
      <Pressable onPress={aoFechar} accessibilityLabel="Fechar o calendário" style={{ flex: 1, backgroundColor: "#000000aa", justifyContent: "center", padding: 20 }}>
        {/* o toque dentro do cartão não fecha */}
        <Pressable onPress={() => {}} accessible={false} style={{ backgroundColor: COR.cartao, borderColor: COR.borda, borderWidth: 1, borderRadius: 14, padding: 14, gap: 6, width: "100%", maxWidth: 380, alignSelf: "center" }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Seta texto="‹" rotulo="Mês anterior" aoTocar={() => setMes(somarMeses(mes, -1))} />
            <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>{mesLongo(mes)}</Text>
            <Seta texto="›" rotulo="Mês seguinte" parada={mes >= hoje.slice(0, 7)} aoTocar={() => setMes(somarMeses(mes, 1))} />
          </View>
          <View style={{ flexDirection: "row" }}>
            {["D", "S", "T", "Q", "Q", "S", "S"].map((d, i) => <Text key={i} style={{ flex: 1, textAlign: "center", color: COR.suave, fontSize: 12 }}>{d}</Text>)}
          </View>
          {semanasDoMes(mes).map((semana, s) => (
            <View key={s} style={{ flexDirection: "row" }}>
              {semana.map((d, i) => {
                if (!d) return <View key={i} style={{ flex: 1 }} />;
                const escolhido = d === dia, futuro = d > hoje;
                return (
                  <Pressable key={i} onPress={() => aoEscolher(d)} disabled={futuro} accessibilityRole="button" accessibilityLabel={`${dataBR(d)}, ${diaDaSemana(d)}`} accessibilityState={{ selected: escolhido, disabled: futuro }}
                    style={{ flex: 1, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: d === hoje ? COR.solar : "transparent", backgroundColor: escolhido ? COR.solar : d >= primeiro && d < dia ? COR.solar + "33" : "transparent" }}>
                    <Text style={{ fontSize: 15, fontWeight: escolhido ? "700" : "400", color: escolhido ? "#000" : COR.texto, opacity: futuro ? 0.3 : 1 }}>{Number(d.slice(8, 10))}</Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 6 }}>
            <Botao pequeno vazio texto="Hoje" aoTocar={() => aoEscolher(hoje)} />
            <Botao pequeno vazio texto="Fechar" aoTocar={aoFechar} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
