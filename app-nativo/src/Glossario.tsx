// "O que significam essas palavras?": as palavras de cada tela. O cartão que abre e fecha é o de ui.tsx.
import { Glossario } from "./ui";

export const PalavrasDoInicio = () => (
  <Glossario palavras={[
    ["kW (quilowatt)", "A força da geração neste instante, como a velocidade de um carro."],
    ["kWh (quilowatt-hora)", "A quantidade de energia gerada ou usada, como a distância percorrida. É o que aparece na conta de luz."],
    ["Inversor", "O aparelho na parede que transforma a energia das placas na energia das tomadas."],
    ["Crédito", "A energia que sobra vai para a rede da Energisa e abate o consumo depois, inclusive em outra casa sua."],
    ["Esperado", "A média prevista no projeto da usina. Dias de chuva ficam abaixo e dias de sol forte ficam acima."],
  ]} />
);

export const PalavrasDoPainel = () => (
  <Glossario palavras={[
    ["Entradas PV1 e PV2", "Os dois lugares do inversor onde se ligam as placas. Cada uma aceita só uma certa corrente; o que passar do limite se perde."],
    ["Tensão (V) e corrente (A)", "A tensão é a pressão da energia e a corrente é a quantidade que passa. Uma vezes a outra dá a potência."],
    ["Potência (W)", "A energia que passa neste instante. 1.000 W são 1 kW."],
    ["kWp", "A potência das placas com o sol mais forte. É o tamanho da usina."],
    ["Aproveitamento", "Quanto do que as placas mandaram saiu do inversor. O normal é perder um pouco."],
    ["Fator de potência", "Diz se a energia sai do inversor de forma eficiente. O melhor é 1."],
  ]} />
);
