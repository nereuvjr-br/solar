// Painel completo: todas as medidas, curvas, geração por dia, custos, faturas e o estado do sistema, por seção.
import { useState } from "react";
import { Text, View } from "react-native";

import { api } from "./api";
import { useDados, useLeitura } from "./dados";
import { diaCurto, hojeISO, mesCurto, num, reais } from "./formato";
import { Curva, GraficoDias } from "./graficos";
import { AvisoCartao, useAvisos } from "./Inicio";
import { COR, Cartao, Indicador, Medidas, Opcoes, Tela, Texto, Vazio, Voltar } from "./ui";
import type { Leitura, Usina } from "./tipos";

type Secao = "agora" | "curvas" | "geracao" | "custos" | "faturas" | "sistema";
const SECOES: [Secao, string][] = [["agora", "Agora"], ["curvas", "Curvas do dia"], ["geracao", "Geração"], ["custos", "Energia e custos"], ["faturas", "Faturas"], ["sistema", "Sistema"]];
const STATUS: Record<number, string> = { 0: "Em repouso", 1: "Verificando a rede", 2: "Gerando", 3: "Com defeito", 4: "Atualizando" };
const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const GRAVIDADE = { critical: "grave", warning: "atenção", info: "informação" } as const;

export function Completo({ aoVoltar }: { aoVoltar?: () => void }) {
  const [secao, setSecao] = useState<Secao>("agora");
  const { d } = useLeitura();
  const usina = useDados(api.usina, 300_000);
  const faturas = useDados(api.faturas, 600_000);
  return (
    <Tela titulo="Painel completo" direita={aoVoltar ? <Voltar aoVoltar={aoVoltar} /> : undefined}>
      <Text style={{ color: COR.suave, fontSize: 13, marginTop: -8 }}>
        {d ? `Última leitura em ${dataBR(d.timestamp)} às ${d.timestamp.slice(11, 19)}` : "Carregando…"}
      </Text>
      <Opcoes valor={secao} aoMudar={setSecao} opcoes={SECOES} />
      {secao === "agora" ? <Agora d={d} u={usina.dados ?? undefined} />
        : secao === "curvas" ? <Curvas />
        : secao === "geracao" ? <Geracao u={usina.dados ?? undefined} porKwh={faturas.dados?.economia_por_kwh} />
        : secao === "custos" ? <Custos f={faturas.dados} />
        : secao === "faturas" ? <Faturas f={faturas.dados} />
        : <Sistema />}
    </Tela>
  );
}

function Agora({ d, u }: { d: Leitura | null; u?: Usina }) {
  const avisos = useAvisos(d);
  if (!d) return <Vazio>Nenhuma leitura do inversor ainda.</Vazio>;
  const dc = d.p_pv1 + d.p_pv2;
  const limiteA = u?.i_max_mppt_a ?? 26;
  const fases = ([[2, d.v_l2, d.i_l2], [3, d.v_l3, d.i_l3]] as const).filter(([, v]) => v > 10);
  const entrada = (n: 1 | 2, v: number, i: number, p: number) => (
    <Cartao key={n} titulo={`Entrada PV${n} das placas`} nota={v < 50 && dc > 500 ? "Sem placas ligadas" : undefined}>
      <Medidas itens={[
        ["Potência", `${num(p)} W`], ["Tensão", `${num(v, 1)} V`], ["Corrente", `${num(i, 1)} A`],
        ["Uso do limite de corrente", `${num((i / limiteA) * 100)}%`, `Limite de ${num(limiteA)} A`],
        ["Parte da geração", dc > 0 ? `${num((p / dc) * 100)}%` : "–"],
      ]} />
    </Cartao>
  );
  return (
    <>
      {avisos.map((a) => <AvisoCartao key={a.id} a={a} />)}
      <Indicador rotulo="Saída do inversor" valor={num(d.p_ativa_total)} unidade="W" cor={COR.solar} pct={u ? (d.p_ativa_total / u.inversor_w) * 100 : null}>
        {u ? <Texto pequeno suave>{num((d.p_ativa_total / u.inversor_w) * 100)}% da capacidade</Texto> : null}
      </Indicador>
      <Indicador rotulo="Entrada das placas" valor={num(dc)} unidade="W" pct={u ? (dc / (u.kwp * 1000)) * 100 : null}>
        {u ? <Texto pequeno suave>{num((dc / (u.kwp * 1000)) * 100)}% dos {num(u.kwp, 2)} kWp</Texto> : null}
      </Indicador>
      <Indicador rotulo="Aproveitamento" valor={dc > 200 ? num((d.p_ativa_total / dc) * 100, 1) : "–"} unidade={dc > 200 ? "%" : undefined}>
        <Texto pequeno suave>Saída ÷ entrada</Texto>
      </Indicador>
      <Indicador rotulo="Gerado no dia" valor={num(d.e_dia, 1)} unidade="kWh" pct={u ? (d.e_dia / u.previsto_dia_kwh) * 100 : null}>
        {u ? <Texto pequeno suave>Esperado: {num(u.previsto_dia_kwh, 1)} kWh</Texto> : null}
      </Indicador>
      <Indicador rotulo="Gerado desde o início" valor={num(d.e_total)} unidade="kWh">
        {u ? <Texto pequeno suave>Desde {dataBR(u.inicio)}</Texto> : null}
      </Indicador>
      <Indicador rotulo="Temperatura" valor={num(d.temp_inversor, 1)} unidade="°C" cor={d.temp_inversor >= 65 ? COR.solar : COR.texto}>
        <Texto pequeno suave>Aviso a partir de 65 °C</Texto>
      </Indicador>
      {entrada(1, d.v_pv1, d.i_pv1, d.p_pv1)}
      {entrada(2, d.v_pv2, d.i_pv2, d.p_pv2)}
      <Cartao titulo="Rede elétrica e inversor">
        <Medidas itens={[
          ["Situação", STATUS[d.status_code] ?? `Código ${d.status_code}`],
          ["Tensão", `${num(d.v_l1, 1)} V`, "Normal entre 200 e 253 V"],
          ["Corrente", `${num(d.i_l1, 1)} A`],
          ...fases.map(([n, v, i]): [string, string] => [`Fase ${n}`, `${num(v, 1)} V, ${num(i, 1)} A`]),
          ["Frequência", `${num(d.f_grid, 2)} Hz`, "Normal perto de 60 Hz"],
          ["Fator de potência", num(d.fator_potencia, 2)],
        ]} />
      </Cartao>
    </>
  );
}

function Curvas() {
  const hoje = hojeISO();
  const { dados, erro } = useDados(() => api.curva(hoje, 500), 60_000);
  const p = dados?.data ?? [];
  if (!dados) return <Vazio>{erro ?? "Carregando…"}</Vazio>;
  const pv = (pre: "i" | "v") => [
    { chave: `${pre}_pv1` as const, nome: "PV1", cor: COR.azul }, { chave: `${pre}_pv2` as const, nome: "PV2", cor: COR.verde },
  ];
  return (
    <>
      <Cartao titulo="Potência (W)"><Curva pontos={p} unidade="W" zero area series={[{ chave: "p_ativa_total", nome: "Saída", cor: COR.solar }, { chave: "p_pv1", nome: "PV1", cor: COR.azul, tracejada: true }, { chave: "p_pv2", nome: "PV2", cor: COR.verde, tracejada: true }]} /></Cartao>
      <Cartao titulo="Corrente das placas (A)"><Curva pontos={p} unidade="A" casas={1} zero series={pv("i")} /></Cartao>
      <Cartao titulo="Tensão das placas (V)"><Curva pontos={p} unidade="V" series={pv("v")} /></Cartao>
      <Cartao titulo="Energia acumulada (kWh)"><Curva pontos={p} unidade="kWh" casas={1} zero area series={[{ chave: "e_dia", nome: "Gerado no dia", cor: COR.verde }]} /></Cartao>
      <Cartao titulo="Temperatura do inversor (°C)"><Curva pontos={p} unidade="°C" casas={1} series={[{ chave: "temp_inversor", nome: "Temperatura", cor: "#fb923c" }]} /></Cartao>
      <Cartao titulo="Tensão da rede (V)"><Curva pontos={p} unidade="V" casas={1} series={[{ chave: "v_l1", nome: "Tensão", cor: COR.verde }]} /></Cartao>
      <Cartao titulo="Frequência da rede (Hz)"><Curva pontos={p} unidade="Hz" casas={2} series={[{ chave: "f_grid", nome: "Frequência", cor: COR.verde }]} /></Cartao>
    </>
  );
}

function Geracao({ u, porKwh }: { u?: Usina; porKwh?: number | null }) {
  const [periodo, setPeriodo] = useState(30);
  const { dados, carregando } = useDados(() => api.diario(periodo), 300_000);
  const dias = dados?.dias ?? [];
  const previsto = u?.previsto_dia_kwh;
  return (
    <>
      {u ? (
        <>
          <Cartao titulo="Gerado e esperado">
            <Medidas itens={[
              ["Desde o início", `${num(u.e_total_kwh)} kWh`, `Esperado: ${num(u.previsto_total_kwh)} kWh em ${num(u.dias)} dias`],
              ["Desempenho", `${num(u.desempenho_pct, 1)}%`],
              ["Média por mês", `${num(u.media_mes_kwh)} kWh`, `Esperado: ${num(u.previsto_mes_kwh)} kWh`],
              ["Deixou de gerar", `${num(u.perda_total_kwh)} kWh`, `Cerca de ${num(u.perda_mes_kwh)} kWh por mês`],
              ["Neste mês", `${num(u.mes.kwh, 1)} kWh`, u.mes.desde ? `${u.mes.dias_medidos} ${u.mes.dias_medidos === 1 ? "dia medido" : "dias medidos"}, desde ${diaCurto(u.mes.desde)}` : undefined],
            ]} />
          </Cartao>
          <Cartao titulo="Dados da usina">
            <Medidas itens={[
              ["Placas", `${u.placas} de ${u.placa_wp} W`], ["Potência das placas", `${num(u.kwp, 3)} kWp`],
              ["Potência do inversor", `${num(u.inversor_w / 1000)} kW`], ["Início da operação", dataBR(u.inicio)],
              ["Maior corrente em 3 dias", u.entradas.i_max_a != null ? `${num(u.entradas.i_max_a, 1)} A` : "–", `Limite de ${num(u.i_max_mppt_a)} A por entrada`],
              ["Entradas em uso", !u.entradas.amostras ? "Sem leituras com sol" : u.entradas.vazia ? `Só a PV${3 - u.entradas.vazia}` : "PV1 e PV2"],
            ]} />
          </Cartao>
        </>
      ) : null}
      <Cartao titulo="Dia a dia" nota={previsto ? `A linha tracejada é o esperado: ${num(previsto, 1)} kWh por dia.` : undefined}>
        <Opcoes valor={periodo} aoMudar={setPeriodo} opcoes={[[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [365, "12 meses"]]} />
        {dias.length === 0 ? <Vazio>{carregando ? "Carregando…" : "Nenhum dia medido neste período."}</Vazio> : (
          <>
            <GraficoDias dias={dias} previsto={previsto} />
            {[...dias].reverse().map((x) => (
              <View key={x.dia} style={{ borderTopColor: COR.borda, borderTopWidth: 1, paddingVertical: 8, gap: 2 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <Text style={{ color: COR.texto, fontWeight: "700" }}>{dataBR(x.dia)}</Text>
                  <Text style={{ color: COR.verde, fontWeight: "700" }}>{num(x.kwh, 1)} kWh{previsto ? ` (${num((x.kwh / previsto) * 100)}%)` : ""}</Text>
                </View>
                <Texto pequeno suave>
                  Pico {num(x.pico_ac_w)} W · placas {num(x.pico_dc_w)} W · {num(x.i_mppt_max_a, 1)} A · {num(x.temp_max_c, 1)} °C · 1ª leitura {x.primeira_leitura.slice(11, 16)}{porKwh ? ` · ${reais(x.kwh * porKwh)}` : ""}
                </Texto>
              </View>
            ))}
          </>
        )}
      </Cartao>
    </>
  );
}

function Custos({ f }: { f?: import("./tipos").FaturasResumo | null }) {
  if (!f?.faturas.length) return <Vazio>Nenhuma conta de luz importada. Importe os PDFs no painel pelo navegador.</Vazio>;
  const t = f.totais;
  return (
    <>
      <Cartao titulo={`Energia, ${mesCurto(t.meses[0])} a ${mesCurto(t.meses.at(-1)!)}`}>
        <Medidas itens={[
          ["Injetada na rede", `${num(t.injetado_kwh)} kWh`], ["Consumida pelas casas", `${num(t.consumo_kwh)} kWh`],
          ["Compensada com créditos", `${num(t.compensado_kwh)} kWh`], ["Paga a preço cheio", `${num(t.pago_cheio_kwh)} kWh`],
          ["Saldo de créditos hoje", `${num(f.saldo_atual_kwh)} kWh`],
          ["Consumo médio por mês", `${num(f.consumo_medio_mes)} kWh`], ["Injetado médio por mês", `${num(f.injetado_medio_mes)} kWh`],
        ]} />
      </Cartao>
      <Cartao titulo="Dinheiro no mesmo período">
        <Medidas itens={[
          ["Você pagou", reais(t.pago_rs)], ["Você economizou", reais(t.economia_rs)], ["Energia", reais(t.energia_rs)],
          ["Taxa dos fios (ajuste GD)", reais(t.ajuste_gd_rs)], ["Iluminação pública (CIP)", reais(t.cip_rs)], ["Encargos", reais(t.encargos_rs)],
          ["Economia por kWh de crédito", f.economia_por_kwh ? reais(f.economia_por_kwh) : "–"],
        ]} />
      </Cartao>
    </>
  );
}

function Faturas({ f }: { f?: import("./tipos").FaturasResumo | null }) {
  if (!f?.faturas.length) return <Vazio>Nenhuma conta de luz importada.</Vazio>;
  return (
    <>
      {[...f.faturas].reverse().map((c) => (
        <Cartao key={`${c.uc}-${c.referencia}`} titulo={`${c.cidade} · ${mesCurto(c.referencia)}`} nota={`Unidade ${c.uc} · ${c.papel} · vence em ${dataBR(c.vencimento)}${c.dias ? ` · ${c.dias} dias` : ""}`}>
          <Medidas itens={[
            ["Valor da fatura", reais(c.valor_total)], ["Economia", reais(c.economia_rs)],
            ["Consumo", `${num(c.consumo_kwh)} kWh`], ["Injetado", c.injetado_kwh != null ? `${num(c.injetado_kwh)} kWh` : "–"],
            ["Compensado", `${num(c.compensado_kwh)} kWh`], ["Pago a preço cheio", `${num(c.pago_cheio_kwh)} kWh`],
            ["Saldo de créditos", c.saldo_kwh != null ? `${num(c.saldo_kwh)} kWh` : "–"], ["Tarifa", c.tarifa != null ? `${reais(c.tarifa)}/kWh` : "–"],
            ["Energia", reais(c.energia_rs)], ["Crédito", reais(c.credito_rs)], ["Taxa dos fios (ajuste GD)", reais(c.ajuste_gd_rs)],
            ["Iluminação pública (CIP)", reais(c.cip_rs)], ["Bandeira", reais(c.bandeira_rs)], ["Encargos", reais(c.encargos_rs)],
          ]} />
        </Cartao>
      ))}
    </>
  );
}

function Sistema() {
  const resumo = useDados(() => api.resumo(), 60_000);
  const alertas = useDados(() => api.avisosRecentes(8), 60_000);
  const logs = useDados(api.logsStats, 300_000);
  const r = resumo.dados;
  return (
    <>
      <Cartao titulo="Coleta de dados hoje">
        <Medidas itens={[
          ["Leituras", num(r?.total_leituras)], ["Primeira leitura", r?.primeira_leitura?.slice(11, 19) ?? "–"], ["Última leitura", r?.ultima_leitura?.slice(11, 19) ?? "–"],
          ["Maior potência", `${num(r?.pico_potencia_w)} W`], ["Maior temperatura", `${num(r?.temp_maxima_c, 1)} °C`],
          ["Avisos nos logs", num(logs.dados?.por_nivel.WARNING ?? (logs.dados ? 0 : null))],
          ["Erros nos logs", num(logs.dados ? (logs.dados.por_nivel.ERROR ?? 0) + (logs.dados.por_nivel.CRITICAL ?? 0) : null)],
        ]} />
      </Cartao>
      <Cartao titulo="Últimos alertas registrados">
        {(alertas.dados?.alertas ?? []).length === 0 ? <Texto suave>Nenhum alerta registrado.</Texto> : alertas.dados!.alertas.map((a) => (
          <View key={a.id} style={{ borderTopColor: COR.borda, borderTopWidth: 1, paddingVertical: 8 }}>
            <Texto>{a.title}</Texto>
            <Texto pequeno suave>{diaCurto(a.timestamp)} às {a.timestamp.slice(11, 16)}, {GRAVIDADE[a.severity]}{a.resolved ? ", resolvido" : ", em aberto"}</Texto>
          </View>
        ))}
      </Cartao>
    </>
  );
}
