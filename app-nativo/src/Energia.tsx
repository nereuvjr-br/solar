// O caminho da energia, das placas até a casa. As setas acendem quando a usina está gerando.
import { Text, View } from "react-native";
import Svg, { Circle, G, Path } from "react-native-svg";

import { COR } from "./ui";

// Cada passo ocupa um terço da largura: 120 de 360. O desenho cabe num quadrado de 28, no meio do círculo.
const PASSOS = [
  { nome: "Placas", texto: "captam o sol", desenho: "M5 5h18l4 18H1zM3.7 11h20.6M2.4 17h23.2M11 5l-2 18M17 5l2 18" },
  { nome: "Inversor", texto: "deixa a energia pronta para uso", desenho: "M16 2L5 16h8l-1 10 11-14h-8z" },
  { nome: "Casa e rede", texto: "a casa usa; a sobra vira crédito", desenho: "M2 14L14 3l12 11M6 11v14h16V11M11 25v-8h6v8" },
];

export function Energia({ gerando }: { gerando: boolean }) {
  const cor = gerando ? COR.solar : COR.suave;
  return (
    <View accessible accessibilityLabel={`Caminho da energia: placas, inversor, casa e rede. ${gerando ? "Passando energia agora." : "Sem energia passando agora."}`}>
      <Svg width="100%" height={60} viewBox="0 0 360 60">
        {PASSOS.map((p, i) => (
          <G key={p.nome}>
            <Circle cx={60 + 120 * i} cy={30} r={28} fill={cor} fillOpacity={gerando ? 0.18 : 0.1} />
            <Path d={p.desenho} transform={`translate(${46 + 120 * i} 16)`} stroke={cor} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            {i > 0 ? <Path d={`M${120 * i - 24} 30h46m-9 -9l9 9l-9 9`} stroke={gerando ? COR.solar : COR.borda} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" /> : null}
          </G>
        ))}
      </Svg>
      <View style={{ flexDirection: "row", marginTop: 6 }}>
        {PASSOS.map((p) => (
          <View key={p.nome} style={{ flex: 1, alignItems: "center", paddingHorizontal: 4 }}>
            <Text style={{ color: "#fff", fontSize: 13, fontWeight: "700" }}>{p.nome}</Text>
            <Text style={{ color: COR.suave, fontSize: 12, textAlign: "center" }}>{p.texto}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
