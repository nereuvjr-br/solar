// Usina: o desempenho em relação ao projeto, o diagnóstico das entradas e o simulador de mais placas.
import { useState } from "react";
import { Text, View } from "react-native";

import { api } from "./api";
import { useDados } from "./dados";
import { dataBR, num, reais } from "./formato";
import { Idade, usePuxar, type Busca } from "./graficos";
import { COR, Barra, Botao, Campo, Cartao, Chave, CopiaDe, Indicador, Medidas, Tela, Texto, Vazio, Voltar } from "./ui";
import type { FaturasResumo, Usina as DadosUsina } from "./tipos";

const LIMITE_13KW = 13000, LIMITE_15KW = 15000;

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
  const passos = [
    "Peça ao instalador para ligar uma string em cada entrada (PV1 e PV2), com o sistema desligado.",
    "Aproveite a visita para limpar as placas.",
    `Acompanhe aqui por 1 ou 2 meses: a média deve se aproximar de ${num(u.previsto_mes_kwh)} kWh.`,
    "Só então avalie comprar mais placas.",
  ];
  return (
    <Cartao titulo={`⚠️ A entrada PV${vazia} está sem placas`} estilo={{ borderColor: COR.solar }}>
      <Texto suave>Toda a geração dos últimos 3 dias entrou pela PV{3 - vazia}, com corrente de até {num(i_max_a, 1)} A. O limite por entrada é {num(u.i_max_mppt_a)} A.</Texto>
      <Texto suave>O mais provável é que as duas strings estejam juntas na mesma entrada. Com sol forte, o inversor corta o que passar do limite, e strings de tamanhos diferentes se atrapalham.</Texto>
      {passos.map((p, i) => <Texto key={p}>{i + 1}. {p}</Texto>)}
    </Cartao>
  );
}

function Simulador({ u, faturas }: { u: DadosUsina; faturas: Busca<FaturasResumo> }) {
  const f = faturas.dados;
  const [placas, setPlacas] = useState(u.placas);
  const [corrigida, setCorrigida] = useState(true);
  const [custo, setCusto] = useState("");

  const temFaturas = !!f?.consumo_medio_mes && f.injetado_medio_mes != null && u.media_mes_kwh != null;
  const usoDireto = temFaturas ? Math.max(u.media_mes_kwh! - f!.injetado_medio_mes!, 0) : 0;
  const necessidade = temFaturas ? f!.consumo_medio_mes! + usoDireto : null;
  const porPlaca = u.previsto_mes_kwh / u.placas;
  const fator = (u.desempenho_pct ?? 100) / 100;
  const gerar = (n: number, ok: boolean) => Math.round(n * porPlaca * (ok ? 1 : fator));
  const geracao = gerar(placas, corrigida);
  const hoje = u.media_mes_kwh ?? gerar(u.placas, false);
  const saldo = necessidade != null ? geracao - necessidade : null;
  const aproveitar = (g: number) => (necessidade != null ? Math.min(g, necessidade) : g);
  const extraUtil = Math.max(aproveitar(geracao) - aproveitar(hoje), 0);
  const ganhoMes = f?.economia_por_kwh ? extraUtil * f.economia_por_kwh : null;
  const investimento = Number(custo.replace(/\./g, "").replace(",", "."));
  const retorno = ganhoMes && investimento > 0 ? investimento / ganhoMes : null;
  const wp = placas * u.placa_wp;
  const aviso = wp > LIMITE_15KW ? "Passa do limite de 15 kW: precisaria de outro inversor."
    : wp > LIMITE_13KW ? "Só se a etiqueta do inversor indicar entrada de até 15 kW. Também exige novo pedido de conexão à Energisa."
    : placas > u.placas ? "Aumentar a usina exige novo pedido de conexão à Energisa." : null;
  const cenarios = [
    ["Hoje", hoje], ["Só corrigir a ligação", gerar(u.placas, true)], ["Corrigir + 3 placas", gerar(u.placas + 3, true)],
    ["Corrigir + 4 placas", gerar(u.placas + 4, true)], ["Corrigir + 7 placas", gerar(u.placas + 7, true)],
  ] as [string, number][];
  const maximo = Math.max(...cenarios.map((c) => c[1]), necessidade ?? 0);

  return (
    <>
      <Cartao titulo="Cenários de geração média por mês"
        nota={necessidade != null ? `O consumo médio das casas é de cerca de ${num(necessidade)} kWh por mês (rede + uso direto estimado).` : f ? "Adicione as contas de luz na aba Contas para comparar com o consumo das casas." : undefined}>
        <Idade q={faturas} />
        {cenarios.map(([nome, kwh], i) => (
          <View key={nome} style={{ gap: 3, marginTop: 4 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Texto suave>{nome}</Texto><Text style={{ color: "#fff", fontWeight: "700", fontSize: 14 }}>{num(kwh)} kWh</Text>
            </View>
            <Barra pct={(kwh / maximo) * 100} cor={i === 0 ? COR.cinza : COR.verde} />
          </View>
        ))}
      </Cartao>

      <Cartao titulo="Simulador">
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View>
            <Texto suave>Número de placas</Texto>
            <Text style={{ color: "#fff", fontSize: 18, fontWeight: "700" }}>{placas} ({num(wp / 1000, 2)} kWp)</Text>
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Botao pequeno vazio texto="−" aoTocar={() => setPlacas((p) => Math.max(u.placas, p - 1))} />
            <Botao pequeno texto="+" aoTocar={() => setPlacas((p) => Math.min(u.placas + 8, p + 1))} />
          </View>
        </View>
        <Chave rotulo="Uma string em cada entrada (ligação corrigida)" valor={corrigida} aoMudar={setCorrigida} />
        <Campo rotulo="Quanto custaria (R$)" value={custo} onChangeText={setCusto} keyboardType="decimal-pad" placeholder="Ex.: 3.500" />
        <Medidas itens={[
          ["Geração por mês", `${num(geracao)} kWh`],
          [saldo != null && saldo < 0 ? "Falta por mês" : "Sobra por mês", saldo != null ? `${num(Math.abs(saldo))} kWh` : "–"],
          ["Economia a mais por mês", reais(ganhoMes)],
          ["O investimento se paga em", retorno ? (retorno < 24 ? `${num(Math.ceil(retorno))} meses` : `${num(retorno / 12, 1)} anos`) : "–"],
        ]} />
        {aviso ? <Texto pequeno cor={COR.solar}>{aviso}</Texto> : null}
        <Texto pequeno suave>
          Estimativa: supõe que a ligação corrigida alcance o previsto no projeto.
          {f?.economia_por_kwh ? ` Cada kWh de crédito poupou ${reais(f.economia_por_kwh)} nas suas faturas, já sem a taxa dos fios.` : ""} O que passar do consumo das casas vira crédito e não entra na economia.
        </Texto>
      </Cartao>
    </>
  );
}
