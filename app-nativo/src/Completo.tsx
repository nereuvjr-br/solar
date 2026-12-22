// Painel completo: todas as medidas, curvas, geração por dia e por mês, custos, faturas e o estado do sistema, por seção.
import { memo, useEffect, useRef, useState, type RefObject } from "react";
import { PixelRatio, Pressable, ScrollView, Text, View } from "react-native";

import { V_DESLIGA, V_MAX, V_MIN } from "./alertas";
import { api } from "./api";
import { EscolhaDia } from "./Calendario";
import { Clima } from "./Clima";
import { useDados, useLeitura } from "./dados";
import { energiaCheia, porMes } from "./faturas";
import { dataBR, diaCurto, hojeISO, mesCurto, num, porMesGeracao, reais, somarDias, somarMeses, type MesGeracao } from "./formato";
import { PalavrasDoPainel } from "./Glossario";
import { Consulta, CORES, Curva, GraficoDias, GraficoMeses, Idade, usePuxar, type SerieMes } from "./graficos";
import { AvisoCartao, useAbertos, useAvisos } from "./Inicio";
import { COR, Barra, Botao, Cartao, CopiaDe, Indicador, Medidas, Opcoes, Tela, Texto, Vazio, Voltar } from "./ui";
import type { DiaGeracao, Fatura, FaturasResumo, Leitura, Usina } from "./tipos";

type Secao = "agora" | "curvas" | "geracao" | "custos" | "faturas" | "sistema";
const SECOES: [Secao, string][] = [["agora", "Agora"], ["curvas", "Curvas do dia"], ["geracao", "Geração"], ["custos", "Energia e custos"], ["faturas", "Faturas"], ["sistema", "Sistema"]];
const STATUS: Record<number, string> = { 0: "Em repouso", 1: "Verificando a rede", 2: "Gerando", 3: "Com defeito", 4: "Atualizando", 5: "Com defeito" };
const GRAVIDADE = { critical: "grave", warning: "atenção", info: "informação" } as const;
const SEM_CONTAS = (f: FaturasResumo) => (f.faturas.length ? null : "Nenhuma conta de luz ainda. Adicione na aba Contas.");

/** A seção aberta deixa aqui o que ela busca, para o puxar para baixo atualizar o que está na tela. */
type Recarga = RefObject<(() => Promise<unknown>) | null>;
const useRecarga = (r: Recarga, ...buscas: (() => Promise<void>)[]) =>
  useEffect(() => { r.current = () => Promise.all(buscas.map((b) => b())); return () => { r.current = null; }; });

export function Completo({ aoVoltar }: { aoVoltar?: () => void }) {
  const [secao, setSecao] = useState<Secao>("agora");
  const leitura = useLeitura();
  const { d } = leitura;
  const usina = useDados(api.usina, 300_000, "usina");
  const faturas = useDados(api.faturas, 600_000, "faturas");
  const recarga = useRef<(() => Promise<unknown>) | null>(null);
  const puxar = usePuxar(...({
    agora: [leitura.recarregar, usina.recarregar], curvas: [], geracao: [usina.recarregar, faturas.recarregar],
    custos: [faturas.recarregar], faturas: [faturas.recarregar], sistema: [],
  } satisfies Record<Secao, (() => Promise<void>)[]>)[secao], async () => recarga.current?.());
  return (
    <Tela titulo="Painel completo" direita={aoVoltar ? <Voltar aoVoltar={aoVoltar} /> : undefined} {...puxar}>
      <Text style={{ color: COR.suave, fontSize: 13, marginTop: -8 }}>
        {d ? `Última leitura em ${dataBR(d.timestamp)} às ${d.timestamp.slice(11, 19)}` : leitura.erro ? "Sem leituras" : "Carregando…"}
      </Text>
      <Opcoes valor={secao} aoMudar={setSecao} opcoes={SECOES} />
      {secao === "agora" ? (
        <>
          <CopiaDe quando={leitura.quando} erro={leitura.erro} />
          {d ? <Agora recarga={recarga} d={d} u={usina.dados ?? undefined} semNoticia={leitura.quando !== null} /> : <Vazio>{leitura.erro ?? "Carregando…"}</Vazio>}
        </>
      ) : secao === "curvas" ? <Curvas recarga={recarga} limiteA={usina.dados?.i_max_mppt_a ?? 26} />
        : secao === "geracao" ? <><Idade q={usina} /><Geracao recarga={recarga} u={usina.dados ?? undefined} porKwh={faturas.dados?.economia_por_kwh} /></>
        : secao === "custos" ? <Consulta q={faturas} vazio={SEM_CONTAS}>{(f) => <Custos f={f} />}</Consulta>
        : secao === "faturas" ? <Consulta q={faturas} vazio={SEM_CONTAS}>{(f) => <Faturas f={f} />}</Consulta>
        : <Sistema recarga={recarga} />}
    </Tela>
  );
}

// ─── Agora ───────────────────────────────────────────────────────────────────

function Agora({ recarga, d, u, semNoticia }: { recarga: Recarga; d: Leitura; u?: Usina; semNoticia: boolean }) {
  const abertos = useAbertos();
  useRecarga(recarga, abertos.recarregar);
  const avisos = useAvisos(d, semNoticia, abertos.dados?.alertas);
  const dc = d.p_pv1 + d.p_pv2;
  const limiteA = u?.i_max_mppt_a ?? 26;
  // Quando o sol muda depressa, a saída lida pode ser de um instante antes da entrada e a conta passaria de 100%
  const aproveitamento = dc > 200 && d.p_ativa_total <= dc ? (d.p_ativa_total / dc) * 100 : null;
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
        {u ? <Texto pequeno suave>{num((d.p_ativa_total / u.inversor_w) * 100)}% de {num(u.inversor_w / 1000)} kW</Texto> : null}
      </Indicador>
      <Indicador rotulo="Entrada das placas" valor={num(dc)} unidade="W" pct={u ? (dc / (u.kwp * 1000)) * 100 : null}>
        {u ? <Texto pequeno suave>{num((dc / (u.kwp * 1000)) * 100)}% dos {num(u.kwp, 2)} kWp</Texto> : null}
      </Indicador>
      <Indicador rotulo="Aproveitamento" valor={aproveitamento != null ? num(aproveitamento, 1) : "–"} unidade={aproveitamento != null ? "%" : undefined}>
        <Texto pequeno suave>Saída ÷ entrada</Texto>
      </Indicador>
      <Indicador rotulo="Gerado no dia" valor={num(d.e_dia, 1)} unidade="kWh" pct={u ? (d.e_dia / u.previsto_dia_kwh) * 100 : null}>
        {u ? <Texto pequeno suave>Esperado: {num(u.previsto_dia_kwh, 1)} kWh</Texto> : null}
      </Indicador>
      <Indicador rotulo="Gerado desde o início" valor={num(d.e_total)} unidade="kWh">
        {u ? <Texto pequeno suave>Desde {dataBR(u.inicio)}</Texto> : null}
      </Indicador>
      <Indicador rotulo="Temperatura interna" valor={num(d.temp_inversor, 1)} unidade="°C" cor={d.temp_inversor >= 65 ? COR.solar : COR.texto}>
        <Texto pequeno suave>Aviso a partir de 65 °C</Texto>
      </Indicador>
      {entrada(1, d.v_pv1, d.i_pv1, d.p_pv1)}
      {entrada(2, d.v_pv2, d.i_pv2, d.p_pv2)}
      <Cartao titulo="Rede elétrica e inversor">
        <Medidas itens={[
          ["Situação", STATUS[d.status_code] ?? `Código ${d.status_code}`],
          ["Tensão", `${num(d.v_l1, 1)} V`, `Normal de ${V_MIN} a ${V_MAX} V; em ${V_DESLIGA} V ele se desliga`],
          ["Corrente", `${num(d.i_l1, 1)} A`],
          ...fases.map(([n, v, i]): [string, string] => [`Fase ${n}`, `${num(v, 1)} V, ${num(i, 1)} A`]),
          ["Frequência", `${num(d.f_grid, 2)} Hz`, "Normal perto de 60 Hz"],
          ["Fator de potência", num(d.fator_potencia, 2)],
        ]} />
      </Cartao>
      <Clima />
      <PalavrasDoPainel />
    </>
  );
}

// ─── Curvas do dia ───────────────────────────────────────────────────────────

const Curvas = memo(function Curvas({ recarga, limiteA }: { recarga: Recarga; limiteA: number }) {
  const hoje = hojeISO();
  const [escolhido, setEscolhido] = useState<string | null>(null); // null = hoje, mesmo quando o dia vira com a tela aberta
  const dia = escolhido ?? hoje;
  const q = useDados(() => api.curva(dia, 500), dia === hoje ? 60_000 : 0, `curva-${dia}`);
  useRecarga(recarga, q.recarregar);
  return (
    <>
      <Cartao><EscolhaDia dia={dia} aoMudar={(d) => setEscolhido(d === hoje ? null : d)} /></Cartao>
      <Consulta q={q} vazio={(h) => (h.data.length ? null : `Não há leituras em ${dataBR(dia)}.`)}>
        {({ data: p }) => {
          const temPv2 = p.some((r) => r.v_pv2 > 50);
          const pv = (g: "i" | "v" | "p", tracejada = false) => [
            { chave: `${g}_pv1` as const, nome: "PV1", cor: COR.azul, tracejada }, ...(temPv2 ? [{ chave: `${g}_pv2` as const, nome: "PV2", cor: COR.verde, tracejada }] : []),
          ];
          return (
            <>
              <Cartao titulo="Potência (W)"><Curva pontos={p} unidade="W" zero area series={[{ chave: "p_ativa_total", nome: "Saída", cor: COR.solar }, ...pv("p", true)]} /></Cartao>
              <Cartao titulo="Corrente das placas (A)" nota={`A linha tracejada é o limite de cada entrada: ${num(limiteA)} A. O que passaria dele se perde.`}>
                <Curva pontos={p} unidade="A" casas={1} zero series={pv("i")} limite={{ valor: limiteA, texto: "Limite" }} />
              </Cartao>
              <Cartao titulo="Tensão das placas (V)"><Curva pontos={p} unidade="V" series={pv("v")} /></Cartao>
              <Cartao titulo="Energia acumulada (kWh)"><Curva pontos={p} unidade="kWh" casas={1} zero area series={[{ chave: "e_dia", nome: "Gerado no dia", cor: COR.verde }]} /></Cartao>
              <Cartao titulo="Temperatura do inversor (°C)"><Curva pontos={p} unidade="°C" casas={1} series={[{ chave: "temp_inversor", nome: "Temperatura", cor: "#fb923c" }]} /></Cartao>
              <Cartao titulo="Tensão da rede (V)"><Curva pontos={p} unidade="V" casas={1} series={[{ chave: "v_l1", nome: "Tensão", cor: COR.verde }]} /></Cartao>
              <Cartao titulo="Frequência da rede (Hz)"><Curva pontos={p} unidade="Hz" casas={2} series={[{ chave: "f_grid", nome: "Frequência", cor: COR.verde }]} /></Cartao>
            </>
          );
        }}
      </Consulta>
    </>
  );
});

// ─── Geração ─────────────────────────────────────────────────────────────────

const Geracao = memo(function Geracao({ recarga, u, porKwh }: { recarga: Recarga; u?: Usina; porKwh?: number | null }) {
  const [periodo, setPeriodo] = useState(30);
  const q = useDados(() => api.diario(periodo), 300_000, `diario-${periodo}`);
  const ano = useDados(() => api.diario(400), 0, "diario-400"); // só ao abrir: os dias passados não mudam
  useRecarga(recarga, q.recarregar, ano.recarregar);
  const previsto = u?.previsto_dia_kwh;
  const colunas: Coluna<DiaGeracao>[] = [
    { nome: "Gerado (kWh)", valor: (x) => x.kwh, formato: (v) => num(Number(v), 1), soma: true },
    { nome: "Do esperado", valor: (x) => (previsto ? (x.kwh / previsto) * 100 : null), formato: (v) => `${num(Number(v))}%` },
    { nome: "Valor em créditos", valor: (x) => (porKwh ? x.kwh * porKwh : null), formato: rs, soma: true },
    { nome: "kWh por kWp", valor: (x) => (u ? x.kwh / u.kwp : null), formato: (v) => num(Number(v), 2) },
    { nome: "Pico de saída (W)", valor: (x) => x.pico_ac_w },
    { nome: "Pico das placas (W)", valor: (x) => x.pico_dc_w },
    { nome: "Corrente máxima (A)", valor: (x) => x.i_mppt_max_a, formato: (v) => num(Number(v), 1) },
    { nome: "Temperatura máxima (°C)", valor: (x) => x.temp_max_c, formato: (v) => num(Number(v), 1) },
    { nome: "Primeira leitura", valor: (x) => x.primeira_leitura.slice(11, 16) },
    { nome: "Leituras", valor: (x) => x.leituras },
  ];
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
              ["Placas", `${u.placas} de ${u.placa_wp} W`], ["Potência das placas", `${num(u.kwp, 3)} kWp`, u.entrada_max_w ? `O inversor aceita até ${num(u.entrada_max_w / 1000)} kW` : undefined],
              ["Potência do inversor", `${num(u.inversor_w / 1000)} kW`, u.inversor_max_w ? `Até ${num(u.inversor_max_w / 1000)} kW no pico` : undefined], ["Início da operação", dataBR(u.inicio)],
              ["Maior corrente em 3 dias", u.entradas.i_max_a != null ? `${num(u.entradas.i_max_a, 1)} A` : "–", `Limite de ${num(u.i_max_mppt_a)} A por entrada`],
              ["Entradas em uso", !u.entradas.amostras ? "Sem leituras com sol" : u.entradas.vazia ? `Só a PV${3 - u.entradas.vazia}` : "PV1 e PV2"],
            ]} />
          </Cartao>
        </>
      ) : null}
      <Cartao titulo="Mês a mês" nota="Só entram dias que já terminaram, e cada mês é comparado com o esperado para o mesmo número de dias.">
        <Consulta q={ano}>{(x) => <GeracaoPorMes dias={x.dias} previsto={previsto} />}</Consulta>
      </Cartao>
      <Cartao titulo="Dia a dia" nota={previsto ? `A linha tracejada é o esperado: ${num(previsto, 1)} kWh por dia.` : undefined}>
        <Opcoes valor={periodo} aoMudar={setPeriodo} opcoes={[[7, "7 dias"], [30, "30 dias"], [90, "90 dias"], [365, "12 meses"]]} />
        <Consulta q={q} vazio={(x) => (x.dias.length ? null : "Nenhum dia medido neste período.")}>
          {(x) => (
            <>
              <GraficoDias dias={x.dias} previsto={previsto} />
              <Tabela key={periodo} colunas={colunas} linhas={[...x.dias].reverse()} id={(l) => l.dia} cabeca="Dia" nome={(l) => [dataBR(l.dia)]} oQue="dias" />
            </>
          )}
        </Consulta>
      </Cartao>
    </>
  );
});

function GeracaoPorMes({ dias, previsto }: { dias: DiaGeracao[]; previsto?: number }) {
  const hoje = hojeISO();
  const meses = porMesGeracao(dias, previsto, hoje).slice(0, 13);
  if (meses.length === 0) return <Vazio>O primeiro mês aparece amanhã, com o primeiro dia completo.</Vazio>;
  const emOrdem = [...meses].reverse();
  const comeco = dias[0].dia > somarDias(hoje, -399) ? dias[0].dia : null; // antes disso o painel ainda não media
  return (
    <>
      {meses.length > 1 ? (
        <GraficoMeses meses={emOrdem.map((m) => mesCurto(m.ref))} texto={(v) => `${num(v)} kWh`} series={[
          { nome: "Gerado", cor: COR.verde, valores: emOrdem.map((m) => m.kwh) },
          ...(previsto ? [{ nome: "Esperado", cor: CORES.neutro, valores: emOrdem.map((m) => m.previsto) }] : []),
        ]} />
      ) : null}
      {meses.map((m) => {
        const pct = m.previsto ? (m.kwh / m.previsto) * 100 : null;
        return (
          <View key={m.ref} style={{ borderTopColor: COR.borda, borderTopWidth: 1, paddingTop: 8, gap: 4 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
              <Text style={{ color: COR.texto, fontWeight: "700" }}>{mesCurto(m.ref)}{m.emCurso ? <Text style={{ color: COR.suave, fontWeight: "400" }}>, até ontem</Text> : null}</Text>
              <Text style={{ color: COR.verde, fontWeight: "700" }}>{num(m.kwh)} kWh{pct != null ? ` (${num(pct)}%)` : ""}</Text>
            </View>
            <Barra pct={pct} cor={pct != null && pct < 95 ? COR.solar : COR.verde} />
            <Texto pequeno suave>{m.previsto ? `O esperado para ${m.dias === 1 ? "1 dia medido" : `${m.dias} dias medidos`} era ${num(m.previsto)} kWh.` : `${m.dias === 1 ? "1 dia medido" : `${m.dias} dias medidos`}.`}{comAnterior(m)}</Texto>
          </View>
        );
      })}
      {comeco ? <Texto pequeno suave>O painel mede a geração desde {dataBR(comeco)}. Para os meses anteriores, veja a energia enviada à rede em Energia e custos.</Texto> : null}
    </>
  );
}
function comAnterior({ ref, anterior: a }: MesGeracao): string {
  if (!a) return "";
  const nome = mesCurto(somarMeses(ref, -1)), n = Math.round(Math.abs(a.pct));
  return ` ${n === 0 ? `Igual a ${nome}` : `${n}% a ${a.pct > 0 ? "mais" : "menos"} que em ${nome}`}, ${a.dias === 1 ? "contando o único dia medido" : `contando os mesmos ${a.dias} dias medidos`} nos dois meses.`;
}

// ─── Energia e custos ────────────────────────────────────────────────────────

/** Cada casa com o nome e a cor que ela tem em todos os gráficos. Duas casas na mesma cidade levam o fim do número da unidade. */
function casas({ unidades }: FaturasResumo) {
  const cores = [CORES.geradora, CORES.recebedora, CORES.outra, CORES.sobra];
  return unidades.map((u, i) => ({
    ...u, cor: cores[i] ?? CORES.neutro, nome: unidades.filter((x) => x.cidade === u.cidade).length > 1 ? `${u.cidade} (${u.uc.slice(-4)})` : u.cidade,
  }));
}

const kwh = (v: number) => `${num(v)} kWh`;
const COBRANCAS: { nome: string; cor: string; valor: (f: Fatura) => number }[] = [
  { nome: "Energia sem crédito", cor: CORES.recebedora, valor: (f) => f.energia_rs },
  { nome: "Taxa dos fios", cor: CORES.geradora, valor: (f) => f.ajuste_gd_rs },
  { nome: "Iluminação pública", cor: CORES.sobra, valor: (f) => f.cip_rs },
  { nome: "Juros e multa", cor: CORES.outra, valor: (f) => f.encargos_rs },
  { nome: "Outras cobranças", cor: CORES.neutro, valor: (f) => f.outros_rs ?? 0 },
];

const Custos = memo(function Custos({ f }: { f: FaturasResumo }) {
  const t = f.totais, n = t.meses.length;
  const outros = f.faturas.reduce((s, x) => s + (t.meses.includes(x.referencia) ? x.outros_rs ?? 0 : 0), 0);
  const hoje: [string, string][] = [
    ["Créditos guardados hoje", kwh(f.saldo_atual_kwh)], ["Consumo médio por mês", `${num(f.consumo_medio_mes)} kWh`], ["Enviado à rede, média por mês", `${num(f.injetado_medio_mes)} kWh`],
  ];
  return (
    <>
      {n === 0 ? <Cartao titulo="Energia" nota="Os totais aparecem quando houver um mês com a conta de todas as casas."><Medidas itens={hoje} /></Cartao> : (
        <>
          <Cartao titulo={`Energia, ${mesCurto(t.meses[0])}${n > 1 ? ` a ${mesCurto(t.meses[n - 1])}` : ""}`} nota="Só os meses com a conta de todas as casas.">
            <Medidas itens={[
              ["Puxada da rede", kwh(t.consumo_kwh), `${kwh(t.consumo_kwh / n)} por mês`],
              ["Enviada à rede pelas placas", kwh(t.injetado_kwh), `${kwh(t.injetado_kwh / n)} por mês`],
              ["Abatida com créditos", kwh(t.compensado_kwh), t.consumo_kwh > 0 ? `${num((t.compensado_kwh / t.consumo_kwh) * 100)}% do que foi puxado` : undefined],
              ["Sem crédito, a preço cheio", kwh(t.pago_cheio_kwh)],
              ...hoje,
            ]} />
          </Cartao>
          <Cartao titulo="Dinheiro no mesmo período">
            <Medidas itens={[
              ["Economia com o solar", reais(t.economia_rs), f.economia_por_kwh ? `${reais(f.economia_por_kwh)} por kWh abatido` : undefined],
              ["Total pago", reais(t.pago_rs), `${reais(t.pago_rs / n)} por mês`],
              ["Energia sem crédito", reais(t.energia_rs)], ["Taxa dos fios", reais(t.ajuste_gd_rs)], ["Iluminação pública", reais(t.cip_rs)], ["Juros e multa", reais(t.encargos_rs)],
              ...(Math.abs(outros) >= 0.005 ? [["Outras cobranças", reais(outros)] as [string, string]] : []),
            ]} />
          </Cartao>
        </>
      )}
      <GraficosContas f={f} />
    </>
  );
});

function GraficosContas({ f }: { f: FaturasResumo }) {
  const unidades = casas(f);
  const recebedoras = unidades.filter((u) => u.papel === "recebedora"), geradoras = unidades.filter((u) => u.papel === "geradora");
  const outra = recebedoras.length === 1 ? recebedoras[0].nome : "as outras casas";
  const teto = Math.max(...f.faturas.map((x) => x.valor_total));
  const refs = [...new Set(f.historico.map((h) => h.referencia))].sort();
  const eixo = refs.length ? mesesEntre(refs[0], refs[refs.length - 1]) : [];
  /** Os meses da casa, sem pular os que não têm conta, e uma medida em cada um */
  const daCasa = (uc: string) => {
    const l = f.faturas.filter((x) => x.uc === uc);
    const meses = l.length ? mesesEntre(l[0].referencia, l[l.length - 1].referencia) : [];
    return { meses: meses.map(mesCurto), por: (v: (x: Fatura) => number | null) => meses.map((ref) => { const x = l.find((c) => c.referencia === ref); return x ? v(x) : null; }) };
  };
  return (
    <>
      <Cartao titulo="Energia puxada da rede por casa (kWh)" nota={geradoras[0] ? `O consumo de ${geradoras[0].nome} é maior do que aparece aqui: o que a casa usa direto das placas não passa pelo relógio.` : undefined}>
        <GraficoMeses meses={eixo.map(mesCurto)} texto={kwh}
          series={unidades.map((u) => ({ nome: u.nome, cor: u.cor, valores: eixo.map((ref) => f.historico.find((h) => h.uc === u.uc && h.referencia === ref)?.kwh) }))} />
      </Cartao>
      {geradoras.map((u) => {
        const { meses, por } = daCasa(u.uc);
        return (
          <Cartao key={u.uc} titulo={`${u.nome}: energia enviada à rede (kWh)`} nota={`O que abateu a própria conta e o que sobrou para ${outra}, ao lado do que a casa puxou.`}>
            <GraficoMeses meses={meses} texto={kwh} series={[
              { nome: "Abateu a própria conta", cor: CORES.geradora, pilha: "enviada", valores: por((x) => (x.injetado_kwh != null ? x.compensado_kwh : null)) },
              { nome: `Sobra para ${outra}`, cor: CORES.sobra, pilha: "enviada", valores: por((x) => x.sobra_kwh) },
              { nome: "Puxado da rede", cor: CORES.neutro, valores: por((x) => x.consumo_kwh) },
            ]} />
          </Cartao>
        );
      })}
      {recebedoras.map((u) => {
        const { meses, por } = daCasa(u.uc);
        return (
          <Cartao key={u.uc} titulo={`${u.nome}: créditos e reserva (kWh)`} nota="Quando o consumo passa do crédito recebido, a reserva cai.">
            <GraficoMeses meses={meses} texto={kwh} series={[
              { nome: "Consumo", cor: CORES.recebedora, linha: true, valores: por((x) => x.consumo_kwh) },
              { nome: "Crédito recebido", cor: CORES.sobra, linha: true, valores: por((x) => x.recebido_kwh) },
              { nome: "Reserva no fim do mês", cor: CORES.neutro, linha: true, tracejada: true, valores: por((x) => x.saldo_kwh) },
            ]} />
          </Cartao>
        );
      })}
      {unidades.map((u) => {
        const { meses, por } = daCasa(u.uc);
        const series: SerieMes[] = COBRANCAS.map((c) => ({ nome: c.nome, cor: c.cor, pilha: "conta", valores: por(c.valor) }));
        return (
          <Cartao key={u.uc} titulo={`${u.nome}: do que é feita a conta (R$)`}>
            <GraficoMeses meses={meses} texto={reais} teto={teto} series={series.filter((s) => s.valores.some((v) => v != null && v >= 0.005))} />
          </Cartao>
        );
      })}
    </>
  );
}

/** De um mês a outro, sem pular nenhum; os 13 mais novos, que é o que cabe na tela. */
function mesesEntre(de: string, ate: string): string[] {
  const l: string[] = [];
  for (let m = ate; m >= de && l.length < 13; m = somarMeses(m, -1)) l.unshift(m);
  return l;
}

// ─── Faturas ─────────────────────────────────────────────────────────────────

const rs = (v: number | string) => reais(Number(v));
const data = (v: number | string) => dataBR(String(v));
const ENERGIA = "Energia (kWh)", CREDITOS = "Créditos (kWh)", VALOR = "Como se chegou ao valor", LEITURA = "Leitura e unidade";
const COLUNAS_FATURA: Coluna<Fatura>[] = [
  { grupo: "Resultado", nome: "Total pago", valor: (f) => f.valor_total, formato: rs, soma: true },
  { grupo: "Resultado", nome: "Economia", valor: (f) => f.economia_rs, formato: rs, soma: true },
  { grupo: ENERGIA, nome: "Puxada da rede", valor: (f) => f.consumo_kwh, soma: true },
  { grupo: ENERGIA, nome: "Por dia", valor: (f) => (f.dias ? f.consumo_kwh / f.dias : null), formato: (v) => num(Number(v), 1) },
  { grupo: ENERGIA, nome: "Enviada à rede", valor: (f) => f.injetado_kwh, soma: true },
  { grupo: ENERGIA, nome: "Gerada", valor: (f) => f.geracao_kwh, soma: true },
  { grupo: ENERGIA, nome: "Usada direto das placas", valor: (f) => f.autoconsumo_kwh, soma: true },
  { grupo: CREDITOS, nome: "Abatidos", valor: (f) => f.compensado_kwh, soma: true },
  { grupo: CREDITOS, nome: "Faltaram", valor: (f) => f.pago_cheio_kwh, soma: true, atencao: true },
  { grupo: CREDITOS, nome: "Para a outra casa", valor: (f) => f.sobra_kwh, soma: true },
  { grupo: CREDITOS, nome: "Recebidos", valor: (f) => f.recebido_kwh, soma: true },
  { grupo: CREDITOS, nome: "Guardados", valor: (f) => f.saldo_kwh },
  { grupo: VALOR, nome: "Tarifa por kWh", valor: (f) => f.tarifa, formato: (v) => `R$ ${num(Number(v), 4)}` },
  { grupo: VALOR, nome: "Energia a preço cheio", valor: energiaCheia, formato: rs, soma: true },
  { grupo: VALOR, nome: "Desconto dos créditos", valor: (f) => -f.credito_rs, formato: rs, soma: true },
  { grupo: VALOR, nome: "Taxa dos fios", valor: (f) => f.ajuste_gd_rs, formato: rs, soma: true },
  { grupo: VALOR, nome: "Iluminação pública", valor: (f) => f.cip_rs, formato: rs, soma: true },
  { grupo: VALOR, nome: "Bandeira", valor: (f) => f.bandeira_rs || null, formato: rs, soma: true },
  { grupo: VALOR, nome: "Juros e multa", valor: (f) => f.encargos_rs || null, formato: rs, soma: true, atencao: true },
  { grupo: VALOR, nome: "Outras cobranças", valor: (f) => f.outros_rs || null, formato: rs, soma: true, atencao: true },
  { grupo: LEITURA, nome: "Dias", valor: (f) => f.dias },
  { grupo: LEITURA, nome: "Início", valor: (f) => f.leitura_inicio, formato: data },
  { grupo: LEITURA, nome: "Fim", valor: (f) => f.leitura_fim, formato: data },
  { grupo: LEITURA, nome: "Vencimento", valor: (f) => f.vencimento, formato: data },
  { grupo: LEITURA, nome: "Unidade", valor: (f) => f.uc },
  { grupo: LEITURA, nome: "Tipo", valor: (f) => (f.papel === "geradora" ? "Geradora" : "Recebedora") },
];

const Faturas = memo(function Faturas({ f }: { f: FaturasResumo }) {
  const [uc, setUc] = useState("");
  const unidades = casas(f);
  const linhas = f.faturas.filter((x) => !uc || x.uc === uc).reverse();
  const parciais = porMes(f).filter((m) => !m.completo);
  return (
    <Cartao titulo="Todas as faturas, item por item" nota="Energia a preço cheio − desconto + taxas = total pago. Para abrir no Excel, salve a planilha na aba Contas.">
      {unidades.length > 1 ? <Opcoes valor={uc} aoMudar={setUc} opcoes={[["", "Todas as casas"], ...unidades.map((u): [string, string] => [u.uc, u.nome])]} /> : null}
      <Tabela key={uc} colunas={COLUNAS_FATURA} linhas={linhas} id={(x) => x.uc + x.referencia} cabeca="Mês" oQue="contas"
        nome={(x) => [mesCurto(x.referencia), unidades.find((u) => u.uc === x.uc)?.nome ?? x.cidade]} />
      {!uc && parciais.length > 0 ? (
        <Texto pequeno suave>O total desta tabela inclui {parciais.map((m) => mesCurto(m.ref)).join(", ")}, que não {parciais.length > 1 ? "têm" : "tem"} a conta de todas as casas. Em Energia e custos só entram os meses completos.</Texto>
      ) : null}
    </Cartao>
  );
});

// ─── Tabela: a primeira coluna fica parada e as outras correm para o lado ────

interface Coluna<T> {
  nome: string; grupo?: string; valor: (l: T) => number | string | null; formato?: (v: number | string) => string;
  /** entra na linha do total */
  soma?: boolean;
  /** acima de zero, em destaque */
  atencao?: boolean;
}
const MAIS_LINHAS = 31;
/** "Usada direto das placas" em duas linhas, para a coluna não ficar larga */
function emDuas(nome: string): string {
  const meio = [...nome.matchAll(/ /g)].map((m) => m.index).sort((a, b) => Math.abs(a - nome.length / 2) - Math.abs(b - nome.length / 2))[0];
  return nome.length < 11 || meio === undefined ? nome : `${nome.slice(0, meio)}\n${nome.slice(meio + 1)}`;
}

function Tabela<T>({ colunas, linhas, id, cabeca, nome, oQue }: {
  colunas: Coluna<T>[]; linhas: T[]; id: (l: T) => string; cabeca: string; nome: (l: T) => [string, string?]; oQue: string;
}) {
  const [ordem, setOrdem] = useState<{ nome: string; desc: boolean } | null>(null);
  const [quantas, setQuantas] = useState(MAIS_LINHAS);
  const visiveis = colunas.filter((c) => linhas.some((l) => c.valor(l) != null)); // coluna sem nenhum dado não aparece
  const por = visiveis.find((c) => c.nome === ordem?.nome);
  const ordenadas = !por ? linhas : [...linhas].sort((a, b) => {
    const x = por.valor(a), y = por.valor(b);
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
    return (x < y ? -1 : x > y ? 1 : 0) * (ordem!.desc ? -1 : 1);
  });
  const mostradas = ordenadas.slice(0, quantas);
  const grupos: { nome?: string; colunas: Coluna<T>[] }[] = [];
  for (const c of visiveis) { const g = grupos[grupos.length - 1]; if (g && g.nome === c.grupo) g.colunas.push(c); else grupos.push({ nome: c.grupo, colunas: [c] }); }
  const texto = (c: Coluna<T>, v: number | string | null) => (v == null ? "–" : c.formato ? c.formato(v) : typeof v === "number" ? num(v) : v);

  // Alturas iguais dos dois lados, ou as linhas não se encontram; crescem com a letra do telefone
  const letra = PixelRatio.getFontScale();
  const alto = { grupo: 20 * letra, cabeca: 40 * letra, linha: (linhas.some((l) => nome(l)[1]) ? 42 : 34) * letra };
  const cel = (i: number) => ({ height: alto.linha, justifyContent: "center" as const, paddingHorizontal: 8, backgroundColor: i % 2 ? undefined : COR.fundo + "88" });
  const topo = { height: alto.cabeca, justifyContent: "flex-end" as const, paddingHorizontal: 8, paddingBottom: 5, borderBottomColor: COR.borda, borderBottomWidth: 1 };
  const total = linhas.length > 1 && visiveis.some((c) => c.soma);
  const pe = { height: 38 * letra, justifyContent: "center" as const, paddingHorizontal: 8, borderTopColor: COR.apagado, borderTopWidth: 1 };
  return (
    <>
      <Texto pequeno suave>Arraste a tabela para o lado para ver as outras colunas. Toque no nome de uma coluna para ordenar.</Texto>
      <View style={{ flexDirection: "row" }}>
        <View style={{ borderRightColor: COR.borda, borderRightWidth: 1, maxWidth: "45%" }}>
          {grupos.some((g) => g.nome) ? <View style={{ height: alto.grupo }} /> : null}
          <View style={topo}><Text style={{ color: COR.suave, fontSize: 12 }}>{cabeca}</Text></View>
          {mostradas.map((l, i) => {
            const [forte, fraco] = nome(l);
            return (
              <View key={id(l)} style={cel(i)}>
                <Text numberOfLines={1} style={{ color: "#fff", fontSize: 13, fontWeight: "700" }}>{forte}</Text>
                {fraco ? <Text numberOfLines={1} style={{ color: COR.suave, fontSize: 11 }}>{fraco}</Text> : null}
              </View>
            );
          })}
          {total ? <View style={pe}><Text numberOfLines={1} style={{ color: "#fff", fontSize: 13, fontWeight: "700" }}>Total</Text><Text numberOfLines={1} style={{ color: COR.suave, fontSize: 11 }}>{linhas.length} {oQue}</Text></View> : null}
        </View>
        <ScrollView horizontal style={{ flex: 1 }}>
          {grupos.map((g, k) => (
            <View key={g.nome ?? k} style={{ borderLeftColor: COR.borda, borderLeftWidth: k ? 1 : 0 }}>
              {g.nome ? <View style={{ height: alto.grupo, paddingHorizontal: 8, justifyContent: "center" }}><Text numberOfLines={1} style={{ color: COR.cinza, fontSize: 12, fontWeight: "700" }}>{g.nome}</Text></View> : null}
              <View style={{ flexDirection: "row" }}>
                {g.colunas.map((c) => {
                  const ativa = ordem?.nome === c.nome;
                  return (
                    <View key={c.nome} style={{ flexGrow: 1 }}>
                      <Pressable style={topo} accessibilityRole="button" accessibilityHint="Ordena por esta coluna"
                        onPress={() => setOrdem(!ativa ? { nome: c.nome, desc: true } : ordem!.desc ? { nome: c.nome, desc: false } : null)}>
                        <Text numberOfLines={2} style={{ color: ativa ? COR.solar : COR.suave, fontSize: 12, textAlign: "right" }}>{emDuas(c.nome)}{ativa ? (ordem!.desc ? " ▼" : " ▲") : ""}</Text>
                      </Pressable>
                      {mostradas.map((l, i) => {
                        const v = c.valor(l);
                        return (
                          <View key={id(l)} style={cel(i)}>
                            <Text numberOfLines={1} style={{ color: v == null || v === 0 ? COR.apagado : c.atencao ? COR.solar : COR.texto, fontSize: 13, textAlign: "right" }}>{texto(c, v)}</Text>
                          </View>
                        );
                      })}
                      {total ? <View style={pe}><Text numberOfLines={1} style={{ color: "#fff", fontSize: 13, fontWeight: "700", textAlign: "right" }}>{c.soma ? texto(c, linhas.reduce((t, l) => t + (Number(c.valor(l)) || 0), 0)) : ""}</Text></View> : null}
                    </View>
                  );
                })}
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
      {linhas.length > quantas ? <Botao pequeno vazio texto={`Mostrar mais ${oQue} (faltam ${linhas.length - quantas})`} aoTocar={() => setQuantas(quantas + 2 * MAIS_LINHAS)} /> : null}
    </>
  );
}

// ─── Sistema ─────────────────────────────────────────────────────────────────

const Sistema = memo(function Sistema({ recarga }: { recarga: Recarga }) {
  const hoje = hojeISO();
  const resumo = useDados(() => api.resumo(hoje), 60_000, `resumo-${hoje}`);
  const alertas = useDados(() => api.avisosRecentes(8), 60_000, "avisos-8");
  const logs = useDados(api.logsStats, 300_000, "logs-stats");
  useRecarga(recarga, resumo.recarregar, alertas.recarregar, logs.recarregar);
  const n = logs.dados?.por_nivel;
  return (
    <>
      <Cartao titulo="Coleta de dados hoje">
        <Consulta q={resumo}>
          {(r) => (
            <Medidas itens={[
              ["Leituras", num(r.total_leituras)], ["Primeira leitura", r.primeira_leitura?.slice(11, 19) ?? "–"], ["Última leitura", r.ultima_leitura?.slice(11, 19) ?? "–"],
              ["Maior potência", `${num(r.pico_potencia_w)} W`], ["Maior temperatura", `${num(r.temp_maxima_c, 1)} °C`],
              ["Avisos nos logs", num(n ? n.WARNING ?? 0 : null)], ["Erros nos logs", num(n ? (n.ERROR ?? 0) + (n.CRITICAL ?? 0) : null)],
            ]} />
          )}
        </Consulta>
      </Cartao>
      <Cartao titulo="Últimos alertas registrados">
        <Consulta q={alertas} vazio={(x) => (x.alertas.length ? null : "Nenhum alerta registrado.")}>
          {(x) => x.alertas.map((a) => (
            <View key={a.id} style={{ borderTopColor: COR.borda, borderTopWidth: 1, paddingVertical: 8 }}>
              <Texto>{a.title}</Texto>
              <Texto pequeno suave>{diaCurto(a.timestamp)} às {a.timestamp.slice(11, 16)}, {GRAVIDADE[a.severity]}{a.resolved ? ", resolvido" : ", em aberto"}</Texto>
            </View>
          ))}
        </Consulta>
      </Cartao>
    </>
  );
});
