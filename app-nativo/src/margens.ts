// As margens da tela (barra de status em cima, botões do Android embaixo), sem biblioteca nativa: o Android novo desenha o
// aplicativo por baixo das barras do sistema, então o conteúdo precisa de folga.
import { StatusBar } from "react-native";

export function useMargens() {
  return { top: StatusBar.currentHeight ?? 28, bottom: 28 };
}
