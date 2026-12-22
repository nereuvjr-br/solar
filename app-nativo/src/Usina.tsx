// Usina: o desempenho em relação ao projeto, o diagnóstico das entradas e o simulador de mais placas.
import { useState } from "react";
import { Text, View } from "react-native";

import { api } from "./api";
import { useDados } from "./dados";
import { dataBR, num, reais } from "./formato";
import { Idade, usePuxar, type Busca } from "./graficos";
import { COR, Barra, Botao, Campo, Cartao, Chave, CopiaDe, Indicador, Medidas, Tela, Texto, Vazio, Voltar } from "./ui";
import { simulador } from "./simulador";
import type { FaturasResumo, Usina as DadosUsina } from "./tipos";

export function Usina({ aoVoltar }: { aoVoltar: () => void }) {
  const usina = useDados(api.usina, 300_000, "usina");
  const faturas = useDados(api.faturas, 600_000, "faturas");
  const puxar = usePuxar(usina.recarregar, faturas.recarregar);
  const u = usina.dados;
  const tela = (c: React.ReactNode) => <Tela titulo="Usina" direita={<Voltar aoVoltar={aoVoltar} />} {...puxar}>{c}</Tela>;
  if (!u) return tela(<Vazio>{usina.erro ?? "Carregando…"}</Vazio>);
  const abaixo = (u.desempenho_pct ?? 100) < 95;
  return tela(
    <>
      <CopiaDe quando={usina.quando} erro={usina.erro} />
      <Texto suave>{u.placas} placas de {u.placa_wp} W ({num(u.kwp, 2)} kWp), inversor de {num(u.inversor_w / 1000)} kW, ligada em {dataBR(u.inicio)}</Texto>
      <Indicador rotulo="Gerado em relação ao projeto" valor={num(u.desempenho_pct, 1)} unidade="%" cor={abaixo ? COR.solar : COR.verde} pct={u.desempenho_pct}>
        <Texto pequeno suave>{u.dias} dias de operação</Texto>
      </Indicador>
      <Cartao>
        <Medidas itens={[
          ["Total gerado", `${num(u.e_total_kwh)} kWh`, `Previsto: ${num(u.previsto_total_kwh)} kWh`],
          ["Média por mês", `${num(u.media_mes_kwh)} kWh`, `Previsto: ${num(u.previsto_mes_kwh)} kWh`],
          ["Deixou de gerar", `${num(u.perda_total_kwh)} kWh`, `Cerca de ${num(u.perda_mes_kwh)} kWh por mês`],
        ]} />
      </Cartao>
      <Diagnostico u={u} />
      <Simulador u={u} faturas={faturas} />
    </>,
  );
}

function Diagnostico({ u }: { u: DadosUsina }) {
  const { vazia, i_max_a, amostras } = u.entradas;
  if (!amostras) return <Cartao titulo="Entradas do inversor"><Texto suave>Sem leituras com sol nos últimos 3 dias. O diagnóstico volta quando houver geração.</Texto></Cartao>;
  if (!vazia) return <Cartao titulo="Entradas do inversor"><Texto>✅ PV1 e PV2 estão recebendo energia. Corrente máxima nos últimos 3 dias: {num(i_max_a, 1)} A de {num(u.i_max_mppt_a)} A.</Texto></Cartao>;
  const { ganhoPct, ganhoLigacao, maximo } = simulador(u);
  const passos = [
    `Mande lavar as placas, cedo, enquanto estão frias. Compare a corrente ao meio-dia, com céu limpo, antes e depois. Ela para em ${num(u.i_max_mppt_a)} A, o limite: se subir perto de 2 A, ou passar a ficar mais tempo nesse valor, era sujeira.`,
    "Peça ao instalador para ligar uma string em cada entrada (PV1 e PV2). Só ele deve mexer: é preciso desligar as placas e a rede, os dois, e esperar 5 minutos.",
    "Na mesma visita, peça para contar as placas de cada string, medir a tensão de cada uma e procurar sombra ou placa com defeito.",
    "Depois do serviço, esta tela deve mostrar energia na PV1 e na PV2. O ganho da ligação é de cerca de 1 kWh por dia, menos do que o tempo faz variar; já o da limpeza aparece nos dias de céu limpo.",
    "Acompanhe a geração de cada dia por 1 ou 2 meses. A média desta tela demora a mudar, porque conta desde o início.",
    `Só então avalie comprar mais placas. O inversor aceita até ${maximo}.`,
  ];
  return (
    <Cartao titulo={`⚠️ A entrada PV${vazia} está sem placas`} estilo={{ borderColor: COR.solar }}>
      <Texto suave>Toda a geração dos últimos 3 dias entrou pela PV{3 - vazia}, com corrente de até {num(i_max_a, 1)} A. O limite por entrada é {num(u.i_max_mppt_a)} A.</Texto>
      <Texto suave>O mais provável é que as duas strings estejam juntas na mesma entrada. Com tamanhos diferentes elas se atrapalham um pouco o dia todo, e nos picos de sol o inversor corta o que passar do limite.</Texto>
      <Texto suave>Separar as duas deve render cerca de {num(ganhoPct)}%, ou {num(ganhoLigacao)} kWh por mês, do jeito que as placas estão hoje. Se elas estiverem sujas, lavar vem primeiro: limpas, elas batem mais vezes no limite, e separar pode render perto de 6%. O resto do que falta para o previsto tem outra causa: sujeira, sombra, placa com defeito ou uma previsão otimista.</Texto>
      {passos.map((p, i) => <Texto key={p}>{i + 1}. {p}</Texto>)}
    </Cartao>
  );
}

function Simulador({ u, faturas }: { u: DadosUsina; faturas: Busca<FaturasResumo> }) {
  const f = faturas.dados;
  const [escolha, setPlacas] = useState(u.placas);
  const [corrigida, setCorrigida] = useState(true);
  const [custo, setCusto] = useState("");

  const { maximo, separadas, ganhoPct, necessidade, cenarios, simular } = simulador(u, f);
  const placas = Math.min(Math.max(escolha, u.placas), maximo); // o total da usina pode mudar com a tela aberta
  const { geracao, saldo, ganhoMes, meses } = simular(placas, corrigida, custo);
  const maior = Math.max(...cenarios.map((c) => c.kwh), necessidade ?? 0);

  return (
    <>
      <Cartao titulo="Cenários de geração média por mês"
        nota={necessidade != null ? `O consumo médio das casas é de cerca de ${num(necessidade)} kWh por mês (rede + uso direto estimado).` : f ? "Adicione as contas de luz na aba Contas para comparar com o consumo das casas." : undefined}>
        <Idade q={faturas} />
        {cenarios.map(({ nome, kwh }, i) => (
          <View key={nome} style={{ gap: 3, marginTop: 4 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Texto suave>{nome}</Texto><Text style={{ color: "#fff", fontWeight: "700", fontSize: 14 }}>{num(kwh)} kWh</Text>
            </View>
            <Barra pct={(kwh / maior) * 100} cor={i === 0 ? COR.cinza : COR.verde} />
          </View>
        ))}
      </Cartao>

      <Cartao titulo="Simulador">
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View>
            <Texto suave>Número de placas</Texto>
            <Text style={{ color: "#fff", fontSize: 18, fontWeight: "700" }}>{placas} ({num((placas * u.placa_wp) / 1000, 2)} kWp)</Text>
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Botao pequeno vazio texto="−" aoTocar={() => setPlacas(Math.max(u.placas, placas - 1))} />
            <Botao pequeno texto="+" aoTocar={() => setPlacas(Math.min(maximo, placas + 1))} />
          </View>
        </View>
        {separadas ? null : <Chave rotulo="Uma string em cada entrada (ligação corrigida)" valor={corrigida} aoMudar={setCorrigida} />}
        <Campo rotulo="Quanto custaria (R$)" value={custo} onChangeText={setCusto} keyboardType="decimal-pad" placeholder="Ex.: 3.500" />
        <Medidas itens={[
          ["Geração por mês", `${num(geracao)} kWh`],
          [saldo != null && saldo < 0 ? "Falta por mês" : "Sobra por mês", saldo != null ? `${num(Math.abs(saldo))} kWh` : "–"],
          ["Economia a mais por mês", reais(ganhoMes)],
          ["O investimento se paga em", meses ? (meses < 24 ? `${num(Math.ceil(meses))} meses` : `${num(meses / 12, 1)} anos`) : "–"],
        ]} />
        {placas > u.placas ? (
          <Texto pequeno cor={COR.solar}>
            {placas === maximo ? `${maximo} placas é o máximo que o inversor aceita. ` : ""}
            Aumentar a usina exige novo pedido de conexão à Energisa. O instalador também precisa conferir a tensão de cada string, que não pode chegar a 550 V, e a da rede, que sobe quando a usina gera mais.
          </Texto>
        ) : null}
        <Texto pequeno suave>
          Estimativa a partir do que a usina gera de verdade: supõe que as placas novas rendam como as atuais{separadas ? ". A média ainda conta o tempo da ligação antiga, então o real tende a ser um pouco maior." : ` e que corrigir a ligação renda cerca de ${num(ganhoPct)}%.`}
          {f?.economia_por_kwh ? ` Cada kWh de crédito poupou ${reais(f.economia_por_kwh)} nas suas faturas, já sem a taxa dos fios.` : ""} O que passar do consumo das casas vira crédito e não entra na economia.
        </Texto>
      </Cartao>
    </>
  );
}
