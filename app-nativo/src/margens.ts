// As margens da tela (barra de status em cima, botões do Android embaixo), sem biblioteca nativa: o Android novo desenha o
// aplicativo por baixo das barras do sistema, então o conteúdo precisa de folga.
import { createContext, useContext } from "react";
import { StatusBar } from "react-native";

/** true quando uma faixa de aviso (App.tsx) já ocupa o alto da tela: o conteúdo abaixo dela não precisa da folga. */
export const TopoOcupado = createContext(false);

/** 48 = a altura da barra com os três botões. Com a navegação por gestos sobra um pouco de espaço, sem esconder nada. */
export function useMargens() {
  return { top: useContext(TopoOcupado) ? 0 : StatusBar.currentHeight ?? 28, bottom: 48 };
}
